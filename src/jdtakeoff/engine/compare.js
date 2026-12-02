// What changed between two readings of a drawing set (round 9, #83: the addendum compare): an earlier set and its
// revision - an addendum, a reissue, revised sheets - each read by the engine, compared sheet by sheet. Pure.
//
//   compareSets(before, after, { standards }) -> { changes: [change], counts: { added, removed, resized, changed, moved } }
//   change = { id, group: 'sheet' | 'schedule' | 'run' | 'device' | 'box', kind: 'added' | 'removed' | 'resized' |
//              'changed' | 'moved', sheet, page (in the revision - an earlier sheet gone: its page in the earlier set,
//              `old: true`), view (a plan view's title), what (words), before, after, box ([x0, y0, x1, y1] in the
//              sheet's points as shown, the revision's sheet) }
//
// Duct lines and air devices are matched by WHERE they are, never by their names (the engine names lines by system,
// longest first: a line added renames the rest), with the takeoff scorer's rules (src/takeoff/evalscore.js matchRuns,
// matchTerminals) and listed as the corrections log would list a correction (src/takeoff/corrections.js), in the words
// of a revision. Schedules are matched by their kind and title, their rows by tag, their cells by header.
import { designTakeoff, designOrigin, forJdcad } from './exports.js';
import { normalizeJob, sizeText } from '../../takeoff/job.js';
import { matchTerminals, renameRuns, renameTerminals } from '../../takeoff/evalscore.js';
import { corrections } from '../../takeoff/corrections.js';
import TAKEOFF_STANDARDS from '../../takeoff/standards.json' with { type: 'json' };

const norm = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const SYS_WORD = { SA: 'Supply', RA: 'Return', EA: 'Exhaust', OA: 'Outside air', TA: 'Transfer' };
const sysWord = (s) => SYS_WORD[s] || s || '?';
const ftIn = (inches) => { const t = Math.round(Math.abs(inches)); return `${Math.floor(t / 12)}'-${t % 12}"`; };

export function compareSets(before, after, { standards = TAKEOFF_STANDARDS } = {}) {
  const changes = [];
  const add = (c) => changes.push({ id: `c${changes.length + 1}`, ...c });

  // ---------------------------------------------------------------- the sheets
  const sheetsOf = (r) => new Map((r.sheets || []).filter((s) => s?.number).map((s) => [norm(s.number), s]));
  const SB = sheetsOf(before), SA = sheetsOf(after);
  for (const [k, s] of SA) {
    const b = SB.get(k);
    if (!b) add({ group: 'sheet', kind: 'added', sheet: s.number, page: s.n, what: `${s.number} ${s.title || ''} is new`.trim(), after: s.title || '' });
    else if (norm(b.title) !== norm(s.title)) add({ group: 'sheet', kind: 'changed', sheet: s.number, page: s.n, what: `${s.number}'s title: ${b.title || '-'} → ${s.title || '-'}`, before: b.title || '', after: s.title || '' });
  }
  for (const [k, b] of SB) if (!SA.has(k)) add({ group: 'sheet', kind: 'removed', sheet: b.number, page: b.n, old: true, what: `${b.number} ${b.title || ''} is no longer in the set`.trim(), before: b.title || '' });

  // ---------------------------------------------------------------- the schedules: by kind and title, rows by tag
  const schedKey = (s) => `${s.kind}|${norm(s.title)}`;
  const schedulesOf = (r) => { const m = new Map(); for (const s of r.schedules || []) { const k = schedKey(s); if (!m.has(k)) m.set(k, s); } return m; };
  const HB = schedulesOf(before), HA = schedulesOf(after);
  for (const [k, s] of HA) {
    const b = HB.get(k);
    const title = s.title || 'a schedule';
    if (!b) { add({ group: 'schedule', kind: 'added', sheet: s.sheet, page: s.page, what: `${title} is new (${s.rows.length} row${s.rows.length === 1 ? '' : 's'})`, box: s.box }); continue; }
    const head = (sc) => new Map(sc.columns.map((c) => [c.key, norm(c.header) || c.key]));
    const hA = head(s), hB = head(b);
    const rowsB = new Map(b.rows.map((r) => [norm(r.tag), r]));
    const rowsA = new Map(s.rows.map((r) => [norm(r.tag), r]));
    for (const [tag, r] of rowsA) {
      const o = rowsB.get(tag);
      if (!o) { add({ group: 'schedule', kind: 'added', sheet: s.sheet, page: s.page, what: `${r.tag} is new on the ${title}`, after: r.cells, box: s.box }); continue; }
      // (cells by their column's header: a column put in or taken out moves the keys)
      const byHead = (row, heads) => new Map(Object.entries(row.cells || {}).map(([key, v]) => [heads.get(key) || key, String(v ?? '').trim()]));
      const ca = byHead(r, hA), cb = byHead(o, hB);
      const diffs = [];
      for (const [hd, v] of ca) { const was = cb.get(hd); if (was !== undefined && norm(was) !== norm(v)) diffs.push({ head: hd, before: was, after: v }); }
      if (diffs.length) add({ group: 'schedule', kind: 'changed', sheet: s.sheet, page: s.page, what: `${r.tag} (${title}): ${diffs.map((d) => `${d.head} ${d.before || '-'} → ${d.after || '-'}`).join('; ')}`, before: Object.fromEntries(diffs.map((d) => [d.head, d.before])), after: Object.fromEntries(diffs.map((d) => [d.head, d.after])), box: s.box });
    }
    for (const [tag, o] of rowsB) if (!rowsA.has(tag)) add({ group: 'schedule', kind: 'removed', sheet: s.sheet, page: s.page, what: `${o.tag} is no longer on the ${title}`, before: o.cells, box: s.box });
  }
  for (const [k, b] of HB) if (!HA.has(k)) add({ group: 'schedule', kind: 'removed', sheet: b.sheet, page: b.page, old: !SA.has(norm(b.sheet)), what: `${b.title || 'A schedule'} is no longer in the set`, box: b.box });

  // ---------------------------------------------------------------- the plan views: by sheet and view title
  const viewKey = (p) => `${norm(p.sheet)}|${norm(p.view?.title)}`;
  const PB = new Map((before.plans || []).map((p) => [viewKey(p), p]));
  for (const pa of after.plans || []) {
    const pb = PB.get(viewKey(pa));
    if (!pb) continue; // (a new sheet or view: said with its sheet)
    for (const c of viewChanges(before, pb, after, pa, standards)) add(c);
  }
  const counts = { added: 0, removed: 0, resized: 0, changed: 0, moved: 0 };
  for (const c of changes) counts[c.kind] = (counts[c.kind] || 0) + 1;
  return { changes, counts };
}

/** One plan view's duct, boxes and air devices compared (the earlier reading pb, the revision's pa). -> [change] */
export function viewChanges(before, pb, after, pa, standards = TAKEOFF_STANDARDS) {
  const out = [];
  const dB = designTakeoff(before, pb), dA = designTakeoff(after, pa);
  const asJob = (d, r) => normalizeJob(forJdcad(d, r.airTypes || {}), { standards });
  const jB = asJob(dB, before), jA = asJob(dA, after);
  // the revision's view in the earlier one's frame (the same sheet: a view's corner may have moved a little)
  const [oxA, oyA] = designOrigin(pa), [oxB, oyB] = designOrigin(pb);
  const ppfA = pa.ptPerFt, ppfB = pb.ptPerFt;
  if (!(ppfA > 0) || !(ppfB > 0)) return out;
  const toB = ([x, y]) => [((oxA + (x / 12) * ppfA) - oxB) / ppfB * 12, ((oyA + (y / 12) * ppfA) - oyB) / ppfB * 12];
  const shift = (j) => ({ ...j, runs: j.runs.map((r) => ({ ...r, pts: r.pts.map(toB) })), terminals: j.terminals.map((t) => ({ ...t, ...(t.xy ? { xy: toB(t.xy) } : {}), ...(t.feed ? { feed: { ...t.feed, tap: toB(t.feed.tap), path: (t.feed.path || []).map(toB) } } : {}) })), vavs: j.vavs.map((v) => ({ ...v, ...(v.xy ? { xy: toB(v.xy) } : {}) })), collars: (j.collars || []).map((c) => ({ ...c, ...(c.xy ? { xy: toB(c.xy) } : {}) })) });
  const jA2 = shift(jA);
  const runMap = matchLines(jA2, jB); // revision id -> earlier id
  const termMap = matchTerminals(jA2, jB);
  const named = renameTerminals(renameRuns(jA2, runMap), termMap);
  // a revision's line or device by the name it has now (its earlier one, or "<id>*")
  const runNow = new Map(), termNow = new Map();
  jA.runs.forEach((r, i) => runNow.set(named.runs[i].id, r));
  jA.terminals.forEach((t, i) => termNow.set(named.terminals[i].tag, t));
  const runB = new Map(jB.runs.map((r) => [r.id, r])), termB = new Map(jB.terminals.map((t) => [t.tag, t]));
  const vavA = new Map(jA.vavs.map((v) => [v.tag, v])), vavB = new Map(jB.vavs.map((v) => [v.tag, v]));
  // where, in the revision's sheet points (shown): its own points, or the earlier ones carried over
  const ptA = ([x, y]) => [oxA + (x / 12) * ppfA, oyA + (y / 12) * ppfA];
  const ptB = ([x, y]) => [oxB + (x / 12) * ppfB, oyB + (y / 12) * ppfB];
  const boxOf = (pts, pt, pad = 6) => { const P = pts.map(pt); const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]); return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad].map((v) => Math.round(v * 10) / 10); };
  const base = { sheet: pa.sheet, page: pa.page, view: pa.view?.title || '' };
  const sizesOf = (r) => [...new Set(r.segs.map((s) => sizeText(s.size)))].join(' > ');
  const len = (r) => r.pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - r.pts[i][0], q[1] - r.pts[i][1]), 0);
  const { items } = corrections(jB, named);
  const seen = new Set();
  for (const it of items) {
    const key = `${it.kind}|${it.item}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (it.kind === 'line-deleted') {
      const r = runB.get(it.item);
      if (r) out.push({ ...base, group: 'run', kind: 'removed', what: `${r.id} (${sysWord(r.sys)}, ${sizesOf(r)}, ${ftIn(len(r))}) is gone`, before: { id: r.id, sizes: sizesOf(r) }, box: boxOf(r.pts, ptB) });
    } else if (it.kind === 'line-drawn') {
      const r = runNow.get(it.item);
      if (r) out.push({ ...base, group: 'run', kind: 'added', what: `${r.id} (${sysWord(r.sys)}, ${sizesOf(r)}, ${ftIn(len(r))}) is new`, after: { id: r.id, sizes: sizesOf(r) }, box: boxOf(r.pts, ptA) });
    } else if (it.kind === 'size') {
      const r = runNow.get(it.item), o = runB.get(it.item);
      if (r && o) out.push({ ...base, group: 'run', kind: 'resized', what: `${o.id === r.id ? r.id : `${r.id} (was ${o.id})`}: ${sizesOf(o)} → ${sizesOf(r)}`, before: sizesOf(o), after: sizesOf(r), box: boxOf(r.pts, ptA) });
    } else if (it.kind === 'system') {
      const r = runNow.get(it.item) || termNow.get(it.item);
      const o = runB.get(it.item) || termB.get(it.item);
      if (r && o) out.push({ ...base, group: r.pts ? 'run' : 'device', kind: 'changed', what: `${r.id || r.tag}: ${sysWord(o.sys)} → ${sysWord(r.sys)}`, before: o.sys, after: r.sys, box: r.pts ? boxOf(r.pts, ptA) : boxOf([r.xy], ptA, 12) });
    } else if (it.kind === 'reshaped' || it.kind === 'moved') {
      const r = runNow.get(it.item), o = runB.get(it.item);
      if (!r || !o) continue;
      const dl = len(r) - len(o);
      // (2 ft longer or shorter: drawn on further or cut back; else a line moved over; a line drawn again on its place,
      // a point put in, is no change)
      if (Math.abs(dl) >= 24) out.push({ ...base, group: 'run', kind: 'moved', what: `${r.id} is ${ftIn(dl)} ${dl > 0 ? 'longer' : 'shorter'} (${ftIn(len(o))} → ${ftIn(len(r))})`, box: boxOf(r.pts, ptA) });
      else if (it.kind === 'moved') out.push({ ...base, group: 'run', kind: 'moved', what: `${r.id} moved over`, box: boxOf(r.pts, ptA) });
    } else if (it.kind === 'box-deleted') {
      const v = vavB.get(it.item);
      if (v?.xy) out.push({ ...base, group: 'box', kind: 'removed', what: `${v.tag} is gone`, box: boxOf([v.xy], ptB, 18) });
    } else if (it.kind === 'box-added') {
      const v = vavA.get(it.item);
      if (v?.xy) out.push({ ...base, group: 'box', kind: 'added', what: `${v.tag} is new`, box: boxOf([v.xy], ptA, 18) });
    } else if (it.kind === 'box-moved') {
      const v = vavA.get(it.item);
      if (v?.xy) out.push({ ...base, group: 'box', kind: 'moved', what: `${v.tag} moved ${ftIn(Math.hypot(...(it.after || [0, 0]).map((a, k) => a - (it.before || [0, 0])[k])))}`, box: boxOf([v.xy], ptA, 18) });
    } else if (it.kind === 'device-deleted') {
      const t = termB.get(it.item);
      if (t?.xy) out.push({ ...base, group: 'device', kind: 'removed', what: `${t.tag}${t.type ? ` (type ${t.type})` : ''} is gone`, box: boxOf([t.xy], ptB, 12) });
    } else if (it.kind === 'device-added') {
      const t = termNow.get(it.item);
      if (t?.xy) out.push({ ...base, group: 'device', kind: 'added', what: `${t.tag}${t.type ? ` (type ${t.type})` : ''} is new`, box: boxOf([t.xy], ptA, 12) });
    }
  }
  // the air devices' own values: type and CFM
  for (const [tag, t] of termNow) {
    const o = termB.get(tag);
    if (!o || !t.xy) continue;
    const d = [];
    if ((o.type || '') !== (t.type || '')) d.push(`type ${o.type || '-'} → ${t.type || '-'}`);
    if ((o.cfm ?? null) !== (t.cfm ?? null)) d.push(`${o.cfm ?? '-'} → ${t.cfm ?? '-'} CFM`);
    if (d.length) out.push({ ...base, group: 'device', kind: 'changed', what: `${t.tag === o.tag ? t.tag : `${t.tag} (was ${o.tag})`}: ${d.join(', ')}`, before: { type: o.type, cfm: o.cfm }, after: { type: t.type, cfm: t.cfm }, box: boxOf([t.xy], ptA, 12) });
  }
  return out;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const segDist = (p, a, b) => {
  const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
  return dist(p, [a[0] + t * vx, a[1] + t * vy]);
};
/** How far polyline A strays from polyline B: its farthest point (sampled every foot) from B. Inches. */
function awayFrom(A, B) {
  let worst = 0;
  for (let i = 0; i + 1 < A.length; i++) {
    const a = A[i], b = A[i + 1], n = Math.max(1, Math.ceil(dist(a, b) / 12));
    for (let k = 0; k <= n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      let d = Infinity;
      for (let j = 0; j + 1 < B.length; j++) d = Math.min(d, segDist(p, B[j], B[j + 1]));
      worst = Math.max(worst, d);
    }
  }
  return worst;
}
const lengthOf = (pts) => pts.slice(1).reduce((a, q, i) => a + dist(q, pts[i]), 0);

/**
 * The revision's duct lines matched to the earlier ones by place: one lying along the other within `tol` inches - the
 * shorter along the longer, so a line drawn on further or cut back is still the same line - at least half as long.
 * Nearest first, one to one. -> Map(revision id -> earlier id)
 */
export function matchLines(after, before, { tol = 18 } = {}) {
  const pairs = [];
  for (const a of after.runs || []) {
    for (const b of before.runs || []) {
      const la = lengthOf(a.pts), lb = lengthOf(b.pts);
      const ratio = Math.min(la, lb) / Math.max(1e-9, Math.max(la, lb));
      if (ratio < 0.5) continue;
      const d = la <= lb ? awayFrom(a.pts, b.pts) : awayFrom(b.pts, a.pts);
      if (d > tol) continue;
      pairs.push({ a: a.id, b: b.id, score: d + (1 - ratio) * tol });
    }
  }
  pairs.sort((x, y) => x.score - y.score);
  const map = new Map(), taken = new Set();
  for (const p of pairs) { if (map.has(p.a) || taken.has(p.b)) continue; map.set(p.a, p.b); taken.add(p.b); }
  return map;
}

/** The changes as a CSV (the revision's words, where each is). */
export function changesCsv(changes) {
  const cell = (v) => { const x = String(v ?? ''); return /[",\n]/.test(x) || /^[=+\-@]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const GROUP = { sheet: 'Sheet', schedule: 'Schedule', run: 'Duct line', device: 'Air device', box: 'VAV box' };
  const rows = [['Change', 'What', 'Sheet', 'View', 'Details'], ...changes.map((c) => [c.kind[0].toUpperCase() + c.kind.slice(1), GROUP[c.group] || c.group, c.sheet || '', c.view || '', c.what])];
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
