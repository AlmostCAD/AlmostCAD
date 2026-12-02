// The Shop Drawing Check (0.74.0; pure, Node-tested): the problems on a shop drawing's duct plans, each with where it is
// (so the sheet can zoom to it) and the fix that clears it, one click away. TAKEOFF's own checks (connections, the ceiling,
// clashes, air flow, counts) are carried onto the sheet; the sheet adds open ends with no HEAD, pieces on no sheet or with
// no number, missing sizes and heights, labels that overlap, runouts with no damper when the notes call for one, straights
// over the joint and gauges under the pressure class.
//
//   sheetChecks({ job, model, standards, pieces, sheets, numbers, gauges, pressureOf, takeoff, fmt })
//       -> { problems: [problem], passed: [{ kind, text }] }
//     job / model / standards / pieces: the takeoff job, buildModel(job, { standards }), takeoffStandards(prefs) and
//       shopPieces(model, job, { standards })
//     sheets: [{ id, name, views: [{ id, box: [x0, y0, x1, y1] (plan inches), labelsOn, labels (placeLabels'), crowded,
//       plabels }] }] in order, duct plan views only; numbers: drawingNumbers(drawing, pieces)
//     gauges: { [pressure class in. wg, as text: '0.5', '1', '2' ...]: [{ upTo (inches of the longest side), gauge }] }
//     pressureOf(piece) -> the pressure class (in. wg) of a shop piece, or null; takeoff: runChecks' problems
//     fmt(inches) -> a length in words (default ft-in to 1/16")
//   problem: { key, kind, sev: 'error' | 'warn' | 'info', text, sub, at: [x, y] | null, items, piece, sheet, view,
//       fix: null | { do, label, ... } }
//     kinds: connection ceiling clash airflow count (carried), open number size height label damper joint gauge
//     fix.do: 'cfm' { tag, cfm } | 'pick' | 'cap' { run, which } | 'labelsOn' { view } | 'showLabel' { view, id } |
//       'pickLabel' { view, id } | 'damper' { tag } | 'branchDamper' { run, at, type } (0.90.0: the spec's damper at every
//       branch take-off; at: plan inches, type: an accessories.js volume damper) | 'gauge' { run, ref, gauge } (ref: fab.js setFab's - the line's,
//       { run, kind: 'line' }, for the pieces that take their line's gauge: one row a line) | 'standards'
//     sheet / view: the first sheet (in order) whose duct plan holds `at`; sorted errors, warnings, notes, then by sheet
//       (none last), top to bottom, left to right
import { sizeWords } from './shoppieces.js';
import { labelText, labelsOverlap } from './ductlabels.js';
import { ftInches } from './draftinput.js';
import { itemKey } from '../takeoff/job.js';
import { VOLUME_DAMPERS } from '../takeoff/accessories.js';
import { kindsRun, passedText } from '../takeoff/checks.js';
import { jointLength, modelPieceIds } from '../takeoff/cuts.js';
import { modelPieceRef, fabFor, pieceFab } from '../takeoff/fab.js';
import { DUCT_STANDARDS } from '../duct/catalog.js';
import { inRange } from './specread.js';

const SEV = { error: 0, warn: 1, info: 2 };
const KIND_WORDS = { straight: 'straight', riser: 'riser', elbow: 'elbow', transition: 'transition', offset: 'offset', tee: 'tee', cap: 'end cap', collar: 'tap', accessory: 'accessory', devcol: 'device tap' };
// the pieces that carry T= / B= on the sheet, and the fittings a gauge is set for
const HEIGHT_KINDS = new Set(['straight', 'elbow', 'transition', 'offset', 'accessory', 'cap']);
const GAUGE_KINDS = new Set(['straight', 'riser', 'elbow', 'transition', 'offset', 'tee', 'cap']);
const PASSED = {
  open: 'No open ends', number: 'Every piece is on a sheet and numbered', size: 'Every duct piece has a size', height: 'Every duct piece has a height',
  label: 'No label overlaps another or lacks a clear spot', damper: 'Every runout has a volume damper', joint: 'No straight is over the joint',
  gauge: 'Every gauge meets its pressure class',
};

const inBox = (b, p) => !!b && !!p && p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
const sizeOk = (s) => !!s && s.w > 0;
const longSide = (s) => (s ? Math.max(s.w || 0, s.shape === 'round' ? 0 : s.d || 0) : 0);

/** A piece the way the list names it: "M straight 24x14", "M elbow 10ø". */
function pieceWords(p) {
  const size = sizeOk(p.size) ? ` ${sizeWords(p.size)}` : '';
  return `${p.run || p.key || 'Duct'} ${KIND_WORDS[p.kind] || p.kind}${size}`;
}

/** The problems and passed checks of a shop drawing (see the header). */
export function sheetChecks({ job, model, standards = {}, pieces = [], sheets = [], numbers = {}, gauges = {}, pressureOf = null, takeoff = [], fmt = null } = {}) {
  const L = fmt || ftInches;
  const problems = [];
  const keys = new Set();
  const ran = new Set();
  const found = new Set();
  const runs = new Map((job?.runs || []).map((r) => [r.id, r]));
  const views = [];
  sheets.forEach((s, si) => (s.views || []).forEach((v) => views.push({ s, v, si })));
  /** The first sheet and view whose duct plan holds a spot. */
  const where = (at) => {
    if (!at) return null;
    for (const w of views) if (inBox(w.v.box, at)) return w;
    return null;
  };
  const add = (p, { own = null } = {}) => {
    if (keys.has(p.key)) return;
    keys.add(p.key);
    const at = p.at && Number.isFinite(p.at[0]) && Number.isFinite(p.at[1]) ? [p.at[0], p.at[1]] : null;
    const w = own || where(at);
    problems.push({ key: p.key, kind: p.kind, sev: p.sev, text: p.text, sub: p.sub || '', at, items: p.items || [], piece: p.piece || null, sheet: w ? w.s.id : null, view: w ? w.v.id : null, fix: p.fix || null });
    found.add(p.kind);
  };
  const pick = { do: 'pick', label: 'Pick It' };
  const itemsOf = (p) => (p.key ? [p.key] : []);

  // 1. TAKEOFF's own, carried (an open end it names gets the cap fix)
  const openEnds = new Map();
  for (const e of model?.ends || []) if (e.kind === 'open' && !/^open ended/i.test(e.note || '')) openEnds.set(`open:${e.run}:${e.which}`, e);
  const tkKeys = new Set(takeoff.map((p) => p.key));
  for (const t of takeoff) {
    let fix = null;
    const tag = /^schedcfm:(.+)$/.exec(t.key)?.[1];
    if (tag) {
      const cfm = (job?.schedules?.vav || []).find((x) => x.tag === tag)?.cfm;
      if (cfm) fix = { do: 'cfm', tag, cfm, label: `Use the Schedule's ${Math.round(cfm).toLocaleString('en-US')} cfm` };
    } else if (openEnds.has(t.key)) {
      const e = openEnds.get(t.key);
      fix = { do: 'cap', run: e.run, which: e.which, label: 'Cap It' };
      ran.add('open');
      found.add('open');
    }
    if (!fix && t.items?.length && !/^openended:/.test(t.key)) fix = { ...pick };
    add({ key: t.key, kind: t.kind, sev: t.sev, text: t.text, sub: t.sub, at: t.at, items: t.items ? t.items.slice() : [], fix });
  }

  // 2. open ends with no HEAD
  ran.add('open');
  for (const e of model?.ends || []) {
    if (e.kind !== 'open' || runs.get(e.run)?.leftOut) continue;
    if (tkKeys.has(`open:${e.run}`) || tkKeys.has(`open:${e.run}:${e.which}`)) { found.add('open'); continue; }
    if (/^open ended/i.test(e.note || '')) {
      const key = `openended:${e.run}:${e.which}`;
      if (tkKeys.has(key)) continue;
      add({ key, kind: 'open', sev: 'info', text: e.alone ? `${e.run} is open below` : `${e.run} is open ended`, sub: e.alone ? 'A riser standing alone, open at the bottom' : e.note, at: e.at, items: [itemKey('run', e.run)] });
      continue;
    }
    add({
      key: `noHead:${e.run}:${e.which}`, kind: 'open', sev: 'warn', text: `Open end, no HEAD: ${sizeWords(e.size)}`,
      sub: `The ${e.which} of ${e.run} is in the air. Cap it (a cap is labelled HEAD) or connect it to a fitting, a box or the next sheet.`,
      at: e.at, items: [itemKey('run', e.run)], fix: { do: 'cap', run: e.run, which: e.which, label: 'Cap It' },
    });
  }

  // 3. numbers
  if (views.length) {
    ran.add('number');
    const numbered = new Set();
    for (const sh of Object.values(numbers || {})) for (const id of Object.keys(sh || {})) numbered.add(id);
    const off = views.filter((w) => w.v.labelsOn === false);
    for (const w of off) {
      const b = w.v.box;
      add({ key: `labelsoff:${w.v.id}`, kind: 'number', sev: 'info', text: 'Labels are off on this plan', sub: 'Its pieces get no numbers and no sizes until the labels are on.', at: b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : null, fix: { do: 'labelsOn', view: w.v.id, label: 'Turn Labels On' } }, { own: w });
    }
    for (const p of pieces) {
      if (!p.fab || numbered.has(p.id)) continue;
      if (off.some((w) => inBox(w.v.box, p.at))) continue; // (its plan has the labels off: that row says so)
      add({ key: `nosheet:${p.id}`, kind: 'number', sev: 'warn', text: `On no sheet: ${pieceWords(p)}`, sub: 'No duct plan on any sheet shows this spot, so it has no number. Widen a plan\'s crop or add a plan that holds it.', at: p.at, items: itemsOf(p), piece: p.id });
    }
    const byId = new Map(pieces.map((p) => [p.id, p]));
    for (const w of views) {
      const hid = w.v.plabels;
      if (w.v.labelsOn === false || !hid || typeof hid !== 'object') continue;
      const nos = numbers?.[w.s.id] || {};
      const seen = new Set();
      for (const id of Object.keys(nos)) {
        const p = byId.get(id);
        if (!p || !inBox(w.v.box, p.at) || (p.kind === 'cap' && p.vertical)) continue;
        const lid = `n:${p.kind === 'riser' ? p.mid : p.id}`;
        if (seen.has(lid) || !hid[lid]?.hide) continue;
        seen.add(lid);
        add({ key: `numhid:${w.v.id}:${lid}`, kind: 'number', sev: 'warn', text: `Number hidden: ${nos[id]}`, sub: `The number of ${pieceWords(p)} was hidden on this plan. Show it again so the shop can find the piece.`, at: p.at, items: itemsOf(p), piece: p.id, fix: { do: 'showLabel', view: w.v.id, id: lid, label: 'Show It' } }, { own: w });
      }
    }
  }

  // 4. sizes and heights
  if (pieces.length) {
    ran.add('size');
    ran.add('height');
    for (const p of pieces) {
      if (!p.fab || p.leftOut || p.kind === 'devcol') continue;
      if (!sizeOk(p.size)) {
        add({ key: `size:${p.id}`, kind: 'size', sev: 'error', text: `No size: ${pieceWords(p)}`, sub: 'The shop cannot cut it without a size. Pick it and give it one.', at: p.at, items: itemsOf(p), piece: p.id, fix: { ...pick } });
        continue;
      }
      if (HEIGHT_KINDS.has(p.kind) && !p.vertical && !(Number.isFinite(p.top) && Number.isFinite(p.bottom))) {
        add({ key: `height:${p.id}`, kind: 'height', sev: 'warn', text: `No height: ${pieceWords(p)}`, sub: 'It has no top (T=) or bottom (B=), so the sheet cannot say where it hangs. Pick it and set its height.', at: p.at, items: itemsOf(p), piece: p.id, fix: { ...pick } });
      }
    }
    for (const r of job?.runs || []) {
      if (r.leftOut) continue;
      (r.segs || []).forEach((sg, i) => {
        if (sizeOk(sg.size)) return;
        const a = r.pts?.[i], b = r.pts?.[i + 1] || a;
        add({ key: `size:run:${r.id}:${i}`, kind: 'size', sev: 'error', text: `No size: ${r.id} stretch ${i + 1}`, sub: 'The shop cannot cut it without a size. Pick it and give it one.', at: a ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null, items: [itemKey('run', r.id)], fix: { ...pick } });
      });
    }
  }

  // 5. labels
  const labelViews = views.filter((w) => w.v.labelsOn !== false && (w.v.labels?.length || 0) > 0);
  if (views.some((w) => w.v.labelsOn !== false)) {
    ran.add('label');
    for (const w of labelViews) {
      const labels = w.v.labels;
      const crowded = new Set();
      for (const l of labels) {
        if (!l.crowded) continue;
        crowded.add(l);
        add({ key: `crowd:${w.v.id}:${l.id}`, kind: 'label', sev: 'warn', text: `Label has no clear spot: ${labelText(l)}`, sub: 'It sits on duct, words or another label. Move it, or turn some labels off.', at: l.c, fix: { do: 'pickLabel', view: w.v.id, id: l.id, label: 'Move It' } }, { own: w });
      }
      // (a grid of the labels' boxes: only labels sharing a cell are asked)
      const bb = labels.map((l) => {
        const a = ((l.ang || 0) * Math.PI) / 180, ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a));
        const hw = (l.w * ca + l.h * sa) / 2, hh = (l.w * sa + l.h * ca) / 2;
        return [l.c[0] - hw, l.c[1] - hh, l.c[0] + hw, l.c[1] + hh];
      });
      let cell = 1;
      for (const b of bb) cell = Math.max(cell, b[2] - b[0], b[3] - b[1]);
      const grid = new Map();
      bb.forEach((b, i) => {
        for (let gx = Math.floor(b[0] / cell); gx <= Math.floor(b[2] / cell); gx++) {
          for (let gy = Math.floor(b[1] / cell); gy <= Math.floor(b[3] / cell); gy++) {
            const k = `${gx},${gy}`;
            const l = grid.get(k);
            if (l) l.push(i); else grid.set(k, [i]);
          }
        }
      });
      const done = new Set();
      for (const list of grid.values()) {
        for (let x = 0; x < list.length; x++) {
          for (let y = x + 1; y < list.length; y++) {
            const i = Math.min(list[x], list[y]), j = Math.max(list[x], list[y]), k = i * labels.length + j;
            if (done.has(k)) continue;
            done.add(k);
            const a = labels[i], b = labels[j];
            if (crowded.has(a) || crowded.has(b)) continue; // (a label with no clear spot has its own row)
            if (bb[i][2] < bb[j][0] || bb[j][2] < bb[i][0] || bb[i][3] < bb[j][1] || bb[j][3] < bb[i][1]) continue;
            if (!labelsOverlap(a, b)) continue;
            add({ key: `ovl:${w.v.id}:${a.id}:${b.id}`, kind: 'label', sev: 'warn', text: `Labels overlap: ${labelText(a)} and ${labelText(b)}`, sub: 'Move one of them so both can be read.', at: b.c, fix: { do: 'pickLabel', view: w.v.id, id: b.id, label: 'Move It' } }, { own: w });
          }
        }
      }
    }
  }

  // 6. a runout with no damper when the notes call for one - or (0.90.0) the job's spec (Read Spec): in every runout, and
  // at every branch take-off (a line tapped off a larger duct, not a box's inlet)
  const specVd = job?.spec?.duct?.dampers || null;
  const vdWho = specVd?.runouts ? 'The spec calls' : 'The notes call';
  if (job?.vdRunouts || specVd?.runouts) {
    ran.add('damper');
    const fedBy = new Map();
    for (const t of job.terminals || []) if (t.feed?.run) fedBy.set(t.feed.run, (fedBy.get(t.feed.run) || 0) + 1);
    const tapped = new Set();
    for (const r of job.runs || []) for (const e of [r.start, r.end]) if (e && (e.k === 'tap' || e.k === 'tee')) { if (e.on) tapped.add(e.on); for (const w of e.with || []) tapped.add(w); }
    // (as TAKEOFF's checks tell a runout line: fed from its end, one device on it, nothing tapped on it)
    const lineDamper = (t) => {
      const r = runs.get(t.feed.run);
      if (!r || !(r.acc || []).some((a) => VOLUME_DAMPERS.has(a.type)) || fedBy.get(r.id) !== 1 || tapped.has(r.id)) return false;
      const ends = [r.pts[0], r.pts[r.pts.length - 1]];
      return t.feed.atEnd === 'end' || t.feed.atEnd === 'start' || ends.some((p) => Math.hypot(p[0] - t.feed.tap[0], p[1] - t.feed.tap[1]) < 12);
    };
    for (const t of job.terminals || []) {
      const r = t.feed && runs.get(t.feed.run);
      if (!r || r.leftOut || t.vd || lineDamper(t)) continue;
      add({ key: `vd:${t.tag}`, kind: 'damper', sev: 'warn', text: `Runout with no damper: ${t.tag}`, sub: `${vdWho} for a volume damper in every runout, and ${t.tag}'s has none. Add one.`, at: t.xy, items: [itemKey('terminal', t.tag)], fix: { do: 'damper', tag: t.tag, label: 'Add a Volume Damper' } });
    }
    if (specVd?.branches) {
      // (a runout is the runout check's; a box's inlet line is balanced by its box)
      const runout = (r) => fedBy.get(r.id) === 1 && !tapped.has(r.id);
      for (const r of job.runs || []) {
        if (r.leftOut || runout(r) || !(r.pts?.length >= 2)) continue;
        const atStart = r.start?.k === 'tap' || r.start?.k === 'tee';
        const atEnd = r.end?.k === 'tap' || r.end?.k === 'tee';
        if (!atStart && !atEnd) continue;
        if ([r.start, r.end].some((e) => e?.k === 'vav_in' || e?.k === 'unit')) continue;
        if ((r.acc || []).some((a) => VOLUME_DAMPERS.has(a.type))) continue;
        // where the fix puts it: a foot into the line from its take-off (the middle of a shorter first straight)
        const pts = atStart ? r.pts : r.pts.slice().reverse();
        const [a, b] = [pts[0], pts[1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const k = len > 24 ? 12 / len : 0.5;
        const at = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        const shape = r.segs?.[atStart ? 0 : r.segs.length - 1]?.size?.shape || 'rect';
        add({ key: `vdb:${r.id}`, kind: 'damper', sev: 'warn', text: `Branch with no damper: ${r.id}`, sub: `The spec calls for a volume damper wherever a branch leaves a larger duct, and ${r.id} has none. Add one near its take-off.`, at, items: [itemKey('run', r.id)], fix: { do: 'branchDamper', run: r.id, at, type: shape === 'round' ? 'round_damper' : shape === 'oval' ? 'oval_damper' : 'damper_sleeve_rect', label: 'Add a Volume Damper' } });
      }
    }
  }

  // 7. a straight over the joint
  if (pieces.length) {
    ran.add('joint');
    const joint = standards?.jointIn?.value || 60;
    const own = jointLength(job, standards);
    for (const p of pieces) {
      if (p.kind !== 'straight' || p.leftOut || !(p.len > joint + 1 / 16)) continue;
      add({ key: `joint:${p.id}`, kind: 'joint', sev: 'warn', text: `Straight ${L(p.len)} over the ${L(joint)} joint`, sub: `${pieceWords(p)} is cut ${L(p.len)}${own !== joint ? `, to the takeoff's own ${L(own)} joint` : ''}; the shop's joint is ${L(joint)}. Pick it and cut it shorter.`, at: p.at, items: itemsOf(p), piece: p.id, fix: { ...pick } });
    }
  }

  // 8. gauges under the pressure class - and (0.90.0) under the job's spec: no duct lighter than its lightest gauge, and its
  // gauge by duct width (Read Spec), the heaviest of what each wants
  if (pieces.length) {
    ran.add('gauge');
    const sched = {};
    for (const [k, rows] of Object.entries(gauges || {})) {
      const list = (Array.isArray(rows) ? rows : []).filter((r) => r && Number(r.upTo) > 0 && Number(r.gauge) > 0).sort((a, b) => a.upTo - b.upTo);
      if (list.length) sched[String(Number(k))] = list;
    }
    const sp = job?.spec?.duct || {};
    const specMin = Number(sp.gauge) >= 10 && Number(sp.gauge) <= 30 ? String(Number(sp.gauge)) : null;
    const specRows = Array.isArray(sp.gauges?.rows) && sp.gauges.rows.length
      ? sp.gauges.rows.map((r) => ({ upTo: r.upTo == null ? Infinity : Number(r.upTo), gauge: String(r.gauge) })).filter((r) => r.upTo > 0 && Number(r.gauge) > 0).sort((a, b) => a.upTo - b.upTo) : null;
    const pg = (what) => (sp.from?.[what]?.page ? ` (spec p. ${sp.from[what].page})` : '');
    if (!Object.keys(sched).length && !specMin && !specRows?.length) {
      add({ key: 'gauge:none', kind: 'gauge', sev: 'info', text: 'No gauge schedule yet', sub: "Set your shop's gauge by duct width for each pressure class in Takeoff Standards, and the check can tell when a gauge is too thin.", at: null, fix: { do: 'standards', label: 'Set It Up' } });
    } else {
      const ids = modelPieceIds(model);
      const byMid = new Map();
      ids.forEach((id, i) => byMid.set(id, model.pieces[i]));
      const dflt = String(DUCT_STANDARDS?.defaults?.gauge ?? '24');
      // what a piece's gauge must be at least, and who says so: the shop's schedule for its class, the spec's table, the
      // spec's lightest gauge - the heaviest of them (the smallest number)
      const wantOf = (cls, side) => {
        const out = [];
        const rows = Number.isFinite(cls) ? sched[String(Math.abs(cls))] : null;
        if (rows) out.push({ gauge: (rows.find((r) => side <= r.upTo) || rows[rows.length - 1]).gauge, by: 'shop' });
        if (specRows?.length && (!sp.gauges.range || (Number.isFinite(cls) && inRange(sp.gauges.range, cls)))) out.push({ gauge: (specRows.find((r) => side <= r.upTo) || specRows[specRows.length - 1]).gauge, by: 'table' });
        if (specMin) out.push({ gauge: specMin, by: 'min' });
        if (!out.length) return null;
        return out.reduce((a, b) => (Number(b.gauge) < Number(a.gauge) ? b : a));
      };
      const whyOf = (w, cl, side) => (w.by === 'shop' ? `the shop's schedule wants ${w.gauge} ga for a ${L(side)} side on the ${cl}" class`
        : w.by === 'table' ? `the spec's gauge table wants ${w.gauge} ga for a ${L(side)} side${pg('gauges')}` : `the spec allows no duct lighter than ${w.gauge} ga${pg('gauge')}`);
      const head = (has, w, cl) => (w.by === 'shop' ? `${has} ga under the ${cl}" class: ${w.gauge} ga` : `${has} ga lighter than the spec: ${w.gauge} ga`);
      // a piece with a gauge of its own (a fitting) is its own row; the rest take their line's gauge: a row a line, its
      // fix the line's gauge (the thickest its pieces want), so a run of thin straights is one row and one click
      const lines = new Map();
      for (const p of pieces) {
        if (!p.fab || p.leftOut || !GAUGE_KINDS.has(p.kind)) continue;
        const cls = typeof pressureOf === 'function' ? pressureOf(p) : null;
        if (!Number.isFinite(cls) && !specMin && !(specRows?.length && !sp.gauges.range)) continue;
        const side = Math.max(longSide(p.size), longSide(p.sizeB));
        if (!(side > 0)) continue;
        const w = wantOf(cls, side);
        if (!w) continue;
        const want = w.gauge;
        const mp = byMid.get(p.mid);
        const ref = mp ? modelPieceRef(mp) : null;
        const f = mp ? fabFor(job, ref) : {};
        if (f.material && f.material !== 'galvanized') continue; // (the schedule is the shop's galvanized)
        const has = String(f.gauge || dflt);
        if (!(Number(has) > Number(want))) continue;
        const cl = !Number.isFinite(cls) ? '' : Math.abs(cls) === 0.5 ? '1/2' : String(Math.abs(cls));
        const own = ref ? pieceFab(job, ref).gauge : null;
        if (own || !p.run) {
          add({ key: `gauge:${p.id}`, kind: 'gauge', sev: 'warn', text: head(has, w, cl), sub: `${pieceWords(p)} is made ${has} ga; ${whyOf(w, cl, side)}.`, at: p.at, items: itemsOf(p), piece: p.id, fix: ref ? { do: 'gauge', run: ref.run, ref, gauge: String(want), label: `Make It ${want} ga` } : null });
          continue;
        }
        const L0 = lines.get(p.run);
        if (!L0) lines.set(p.run, { run: p.run, has, std: !f.gauge, cl, want, w, side, first: p, n: 1 });
        else {
          L0.n++;
          if (Number(want) < Number(L0.want)) { L0.want = want; L0.w = w; L0.cl = cl; L0.side = side; L0.first = p; }
        }
      }
      for (const g of lines.values()) {
        const p = g.first;
        add({
          key: `gauge:line:${g.run}`, kind: 'gauge', sev: 'warn', text: `${g.run}: ${head(g.has, g.w, g.cl)}`,
          sub: `${g.n === 1 ? 'A piece' : `${g.n} pieces`} of ${g.run} ${g.n === 1 ? 'is' : 'are'} ${g.has} ga${g.std ? ' (the standard)' : ''}; ${whyOf(g.w, g.cl, g.side).replace(/ a (\S+) side/, ' its $1 side')}. The fix makes the line ${g.want} ga.`,
          at: p.at, items: [itemKey('run', g.run)], piece: p.id, fix: { do: 'gauge', run: g.run, ref: { run: g.run, kind: 'line' }, gauge: String(g.want), label: `Make It ${g.want} ga` },
        });
      }
    }
  }

  // sorted: errors, warnings, notes; sheets in order (none last); top to bottom, left to right
  const sheetRank = new Map(sheets.map((s, i) => [s.id, i]));
  const rank = (p) => (p.sheet != null && sheetRank.has(p.sheet) ? sheetRank.get(p.sheet) : Infinity);
  problems.sort((a, b) => SEV[a.sev] - SEV[b.sev] || (rank(a) === rank(b) ? 0 : rank(a) < rank(b) ? -1 : 1)
    || (a.at && b.at ? b.at[1] - a.at[1] || a.at[0] - b.at[0] : a.at ? -1 : b.at ? 1 : 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const taken = new Set(takeoff.map((p) => p.kind));
  const passed = [];
  if (job) for (const k of kindsRun(job)) if (!taken.has(k)) passed.push({ kind: k, text: passedText(k, job) });
  for (const k of Object.keys(PASSED)) if (ran.has(k) && !found.has(k)) passed.push({ kind: k, text: k === 'damper' && specVd?.branches ? 'Every runout and branch has a volume damper' : PASSED[k] });
  return { problems, passed };
}
