// DRAWING's Changes from the Contract Drawings (0.76.0, update C3 - the roadmap's update 4 ends "It also lists every
// change from the contract drawings, for your submittal letter or an RFI"): what AlmostTakeoff read off the contract
// drawings (the takeoff's reading, kept when it opened: TAKEOFF's engineRead) against the takeoff as it is now, in a
// submittal letter's words - a duct resized, moved, rerouted, extended, added or taken out, a damper added, a fitting
// changed, a box or an air device moved, added or taken out. corrections.js says what differs; this sorts it out:
//   - a change from the drawings (listed, numbered, in the table): what the shop decides - sizes typed, lines moved,
//     drawn or taken out, dampers, fittings, boxes, air devices, flex, collars;
//   - a reading fix (left out): an edit that put right what the engine misread - a duct's or a device's system, a size
//     the drawing never labelled, a weak or short false duct taken out, a connection made or let go by hand, heights
//     (no contract drawing gives them, as a rule), a flex runout drawn again;
//   - no change at all: a joint put in a straight (Split), a line cut in two whose parts still run where it ran.
// What you decide wins (marks: key -> true | false) and the reason you type goes with the row (why: key -> words).
// Pure: two jobs (job.js shape) in, rows out.
//
//   contractChanges(read, now, { marks, why, fmt }) -> { rows: [{ key, kind, group, item, what, sub, change, auto,
//     why, at, items }], changes, fixes } (rows in the groups' order; `change` true: listed in the letter and the table)
//   whereOn(sheets, at) -> { sheet, view } | null: the first duct plan showing a plan point, as the check's rows find it
//   changesText(rows) -> the numbered list for the letter or an RFI;  changesCsv(rows) -> the same as CSV
//   changesTable(rows) -> the sheet table's rows: [{ no, item, change, reason }]
import { corrections, reasonOf, sizeWord, endWord, endKey } from '../takeoff/corrections.js';
import { SYSTEMS, itemKey } from '../takeoff/job.js';
import { VOLUME_DAMPERS } from '../takeoff/accessories.js';
import { fittingLabelOf } from '../duct/jdfittings.js';
import { ftInches } from './draftinput.js';

export const CHANGES_TITLE = 'CHANGES FROM THE CONTRACT DRAWINGS';

/** The groups, in the order the list and the table give them. */
export const CHANGE_GROUPS = [
  ['size', 'Sizes'], ['route', 'Routes'], ['added', 'Added'], ['removed', 'Taken out'], ['acc', 'Dampers and accessories'],
  ['fitting', 'Fittings'], ['box', 'Boxes'], ['device', 'Air devices'], ['runout', 'Runouts, flex and collars'],
  ['connection', 'Connections'], ['system', 'Systems'], ['height', 'Heights'],
];
const GROUP_AT = new Map(CHANGE_GROUPS.map(([g], i) => [g, i]));

// how far a line, a box or a device may move, and how much longer or shorter a line may get, before it is a change:
// a takeoff solved again moves things a fraction of an inch (corrections.js takes 6" for a point that moved)
const MOVE_IN = 6;
const LEN_IN = 3;
const ON_PATH_IN = 1.5;

const sysWord = (s) => SYSTEMS[s]?.word || String(s || '?').toLowerCase();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const polyLen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); return L; };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function polyDist(p, pts) {
  if (pts.length === 1) return dist(p, pts[0]);
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(p, pts[i - 1], pts[i]));
  return d;
}
/** Points along a line every 6", its corners and ends too. */
function samples(pts, step = 6) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (pts.length) out.push(pts[pts.length - 1]);
  return out;
}
/** Whether every point along `pts` lies on one of `lines` (within `tol`), and the farthest any is off them. */
function onLines(pts, lines, tol = ON_PATH_IN) {
  let all = true, far = 0;
  for (const p of samples(pts)) {
    const d = Math.min(...lines.map((q) => polyDist(p, q)));
    if (d > tol) all = false;
    far = Math.max(far, d);
  }
  return { all, far };
}
/** The middle of a line (halfway along it). */
function middle(pts) {
  if (!pts?.length) return null;
  const half = polyLen(pts) / 2;
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const L = dist(pts[i - 1], pts[i]);
    if (s + L >= half && L > 0) { const t = (half - s) / L; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    s += L;
  }
  return pts[0];
}
/** The most any point of a line moved, the same number of points (either way round), as corrections.js measures it. */
function movedBy(a, b) {
  const same = Math.max(...a.map((p, i) => dist(p, b[i])));
  const flip = Math.max(...a.map((p, i) => dist(p, b[b.length - 1 - i])));
  return Math.min(same, flip);
}

/** The unique sizes of lines' straights, in order ("14x10", "12x8"). */
const sizesOf = (runs) => [...new Set(runs.flatMap((r) => (r.segs || []).map((s) => sizeWord(s.size))))];

/** What a line's fittings are, as words that do not hang on its vertex numbers: ['elbow:radius', 'j:<type>', ...]. */
function fitEntries(runs) {
  const out = [];
  for (const r of runs) {
    for (const v of Object.values(r.fit || {})) {
      if (!v || typeof v !== 'object') continue;
      if (v.elbow) out.push(`elbow:${v.elbow}`);
      if (v.offsetDeg) out.push(`offset:${v.offsetDeg}`);
      if (v.jElbow?.type) out.push(`j:${v.jElbow.type}`);
      if (v.jTrans?.type) out.push(`j:${v.jTrans.type}`);
    }
    for (const e of [r.start, r.end]) if (e?.jt?.type) out.push(`j:${e.jt.type}`);
  }
  return out.sort();
}
function fitLabel(e) {
  const [k, v] = [e.slice(0, e.indexOf(':')), e.slice(e.indexOf(':') + 1)];
  if (k === 'elbow') return `${v} elbow`;
  if (k === 'offset') return `${v}° offset`;
  return fittingLabelOf(v).toLowerCase();
}
/** What is in `a` and not in `b` (multisets of words). */
function minus(a, b) {
  const left = [...b], out = [];
  for (const x of a) { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); else out.push(x); }
  return out;
}
const list = (xs) => { const u = [...new Set(xs)]; return u.length <= 2 ? u.join(' and ') : `${u.slice(0, -1).join(', ')} and ${u.at(-1)}`; };
const accLabel = (a) => `${VOLUME_DAMPERS.has(a.type) ? 'volume damper' : fittingLabelOf(a.type).toLowerCase()}${a.mark ? ` (${a.mark})` : ''}`;

/** The changes (see the header). */
export function contractChanges(read, now, { marks = {}, why = {}, fmt = ftInches } = {}) {
  const rows = [];
  if (!read || !now) return { rows, changes: 0, fixes: 0 };
  const add = (r) => rows.push(r);
  const readIds = new Set((read.runs || []).map((r) => r.id));
  const N = new Map((now.runs || []).map((r) => [r.id, r]));

  // ---------------------------------------------------------------- duct lines, each with what it became
  // (a line named again since it was read - its system changed: SA-27 -> RA-27 - is known by the name it was read as;
  // a line cut in two keeps its name on one part and the other is the name and the next letter: SA-4b, SA-4c)
  const asRead = (r) => (r.readAs && readIds.has(r.readAs) && !N.has(r.readAs) ? r.readAs : r.id);
  const partOf = (id) => { const m = /^(.*\d)([b-y])$/.exec(id); return m && readIds.has(m[1]) && !readIds.has(id) ? m[1] : null; };
  const groups = new Map(), drawn = [];
  for (const r of now.runs || []) {
    const id = asRead(r);
    const base = readIds.has(id) ? id : partOf(id);
    if (base) { if (!groups.has(base)) groups.set(base, []); groups.get(base).push(r); } else drawn.push(r);
  }
  for (const [base, G] of groups) G.sort((x, y) => (asRead(x) === base ? -1 : asRead(y) === base ? 1 : natural(x.id, y.id)));
  // (a line gone by its name whose duct is still there, within 6": joined into another line - Trim/Extend to Corner, a
  // line run on through it - or deleted and drawn again where it ran. Neither is duct taken out: a line joined is
  // compared with the one it joined, a line drawn again as the line it stands for)
  const baseOf = new Map();
  for (const [base, G] of groups) for (const r of G) baseOf.set(r.id, base);
  const joined = new Map(), gone = new Set();
  const nowLines = (now.runs || []).filter((r) => r.pts?.length).map((r) => r.pts);
  for (const a of read.runs || []) {
    if (groups.has(a.id) || !a.pts?.length || !nowLines.length || !onLines(a.pts, nowLines, MOVE_IN).all) continue;
    const S = samples(a.pts);
    let heir = null, best = Infinity;
    for (const r of now.runs || []) {
      if (!r.pts?.length) continue;
      const d = S.reduce((t, p) => t + polyDist(p, r.pts), 0) / S.length;
      if (d < best) { best = d; heir = r; }
    }
    const hb = heir ? baseOf.get(heir.id) : null;
    if (hb) {
      if (!joined.has(hb)) joined.set(hb, []);
      joined.get(hb).push(a);
      gone.add(a.id);
    } else if (heir && drawn.includes(heir)) {
      drawn.splice(drawn.indexOf(heir), 1);
      groups.set(a.id, [heir]);
      baseOf.set(heir.id, a.id);
    }
  }

  for (const a of read.runs || []) {
    if (gone.has(a.id)) continue;
    const G = groups.get(a.id) || [];
    const J = joined.get(a.id) || [];
    const A = [a, ...J];
    const runKey = (k) => `${k}|${a.id}`;
    const name = G[0]?.id || a.id;
    const named = `${A.map((x) => x.id).join(' + ')}${name !== a.id || G.length > 1 || J.length ? ` (now ${G.map((r) => r.id).join(', ')})` : ''}`;
    const pick = G.map((r) => itemKey('run', r.id));
    if (!G.length) {
      const { reason } = reasonOf({ kind: 'line-deleted', item: a.id }, read, now);
      const fix = reason === 'false_duct_removed';
      add({ key: runKey('removed'), kind: 'line-deleted', group: 'removed', item: a.id, what: `taken out (${sizesOf([a]).join(' > ')} ${sysWord(a.sys)} duct, ${fmt(polyLen(a.pts))})`,
        sub: fix ? 'Left out as a reading fix: a weak, short or unsized line the engine read as duct, taken out. Mark it a change if the drawings do show it.' : 'On the contract drawings, not on the shop drawing.',
        auto: !fix, at: middle(a.pts), items: [] });
      continue;
    }
    // its system (the drawings' own: a change of system put right what the engine read)
    if (a.sys !== G[0].sys) {
      add({ key: runKey('system'), kind: 'system', group: 'system', item: named, what: `is ${sysWord(G[0].sys)} (the engine read ${sysWord(a.sys)})`,
        sub: 'Left out as a reading fix: a duct\'s system is the drawings\' own, so this put right what the engine read. Mark it a change if the shop changed it.', auto: false, at: middle(G[0].pts), items: pick });
    }
    // its sizes
    const sa = sizesOf(A), sg = sizesOf(G);
    if ([...sa].sort().join('|') !== [...sg].sort().join('|')) {
      let what;
      const one = !J.length && G.length === 1 && G[0].segs.length === a.segs.length;
      const pairs = one ? [...new Set(a.segs.map((s, i) => [sizeWord(s.size), sizeWord(G[0].segs[i].size)]).filter(([x, y]) => x !== y).map((p) => p.join(' to ')))] : [];
      if (pairs.length === 1) what = `resized from ${pairs[0]}`;
      else if (pairs.length > 1) what = `resized: ${pairs.join(', ')}`;
      else what = `resized from ${sa.join(' > ')} to ${sg.join(' > ')}`;
      const unlabelled = /size not label{1,2}ed/.test(a.note || '');
      add({ key: runKey('size'), kind: 'size', group: 'size', item: named, what,
        sub: unlabelled ? `Left out as a reading fix: the drawing never labelled this duct (the engine took ${sa.join(' > ')} from its drawn width). Mark it a change if the drawn size is the design's.` : `The contract drawings show ${sa.join(' > ')}; the shop drawing has ${sg.join(' > ')}.`,
        auto: !unlabelled, at: middle(G[0].pts), items: pick });
    }
    // where it runs
    if (!J.length && G.length === 1 && G[0].pts.length === a.pts.length) {
      const m = movedBy(a.pts, G[0].pts);
      if (m > MOVE_IN) add({ key: runKey('route'), kind: 'moved', group: 'route', item: named, what: `moved ${fmt(m)}`, sub: `Its corners and ends moved up to ${fmt(m)} from where the drawings show them.`, auto: true, at: middle(G[0].pts), items: pick });
    } else {
      const lines = G.map((r) => r.pts), was = A.map((x) => x.pts);
      const Ra = was.map((q) => onLines(q, lines)), B = lines.map((q) => onLines(q, was));
      const La = was.reduce((t, q) => t + polyLen(q), 0), Lg = lines.reduce((t, q) => t + polyLen(q), 0);
      const readOn = Ra.every((x) => x.all), nowOn = B.every((x) => x.all);
      let what = null, sub = '';
      if (readOn && !nowOn) { if (Lg - La > LEN_IN) { what = `extended ${fmt(Lg - La)}`; sub = `It runs where the drawings show it and on ${fmt(Lg - La)} more.`; } }
      else if (!readOn && nowOn) {
        if (La - Lg > LEN_IN) {
          what = G.length > 1 ? `cut in two, ${fmt(La - Lg)} taken out` : `shortened ${fmt(La - Lg)}`;
          sub = G.length > 1 ? `${G.map((r) => r.id).join(' and ')} still run where the drawings show it; ${fmt(La - Lg)} of duct between them is gone.` : `It stops ${fmt(La - Lg)} short of where the drawings show it.`;
        }
      } else if (!readOn && !nowOn) {
        const far = Math.max(...Ra.map((x) => x.far), ...B.map((x) => x.far));
        if (far > MOVE_IN) { what = 'rerouted'; sub = `Its path moved up to ${fmt(far)} from where the drawings show it.`; }
      }
      if (what) add({ key: runKey('route'), kind: 'reshaped', group: 'route', item: named, what, sub, auto: true, at: middle(G[0].pts), items: pick });
    }
    // its fittings (their kinds, not their vertex numbers: a joint put in renumbers them; lines joined make their corner)
    const fa = fitEntries([a]), fg = fitEntries(G);
    if (!J.length && fa.join('|') !== fg.join('|')) {
      const plus = minus(fg, fa).map(fitLabel), less = minus(fa, fg).map(fitLabel);
      const what = plus.length && less.length ? `${list(plus)} in place of ${list(less)}` : plus.length ? `${list(plus)} added` : `${list(less)} taken out`;
      add({ key: runKey('fitting'), kind: 'fitting', group: 'fitting', item: named, what, sub: 'Its fittings are not the ones the drawings show.', auto: true, at: middle(G[0].pts), items: pick });
    }
    // its dampers and accessories: each matched to its own kind on what it became
    const left = G.flatMap((r) => (r.acc || []).map((x) => ({ x, run: r.id })));
    const seen = new Map();
    const accRow = (how, x, d, run) => {
      const n = (seen.get(`${how}|${x.type}`) || 0);
      seen.set(`${how}|${x.type}`, n + 1);
      const L = accLabel(x);
      add({ key: `acc|${a.id}|${how}|${x.type}|${n}`, kind: 'accessory', group: 'acc', item: run || named,
        what: how === 'moved' ? `${L} moved ${fmt(d)}` : `${L} ${how === 'added' ? 'added' : 'taken out'}`,
        sub: how === 'added' ? `A ${L} the drawings do not show.` : how === 'moved' ? `The ${L} sits ${fmt(d)} from where the drawings show it.` : `The drawings show a ${L} here; the shop drawing has none.`,
        auto: true, at: x.xy || middle(G[0].pts), items: pick });
    };
    for (const x of A.flatMap((y) => y.acc || [])) {
      let best = -1, bd = Infinity;
      left.forEach((y, i) => { if (y.x.type === x.type && (y.x.mark || '') === (x.mark || '') && y.x.xy && x.xy) { const d = dist(y.x.xy, x.xy); if (d < bd) { bd = d; best = i; } } });
      if (best < 0) { accRow('removed', x); continue; }
      const [y] = left.splice(best, 1);
      if (bd > MOVE_IN) accRow('moved', y.x, bd, y.run !== a.id ? y.run : null);
    }
    for (const y of left) accRow('added', y.x, 0, y.run !== a.id ? y.run : null);
    // what its ends are connected to: the ends of what it became nearest its own two ends
    const ends = G.flatMap((r) => [[r.start, r.pts[0]], [r.end, r.pts.at(-1)]]);
    const nearest = (p) => ends.reduce((b, e) => (dist(e[1], p) < dist(b[1], p) ? e : b), ends[0])[0];
    const s1 = nearest(a.pts[0]), e1 = nearest(a.pts.at(-1));
    if (!J.length && [endKey(a.start), endKey(a.end)].sort().join('|') !== [endKey(s1), endKey(e1)].sort().join('|')) {
      const { reason, evidence } = reasonOf({ kind: 'connection', item: a.id, before: [a.start, a.end], after: [s1, e1] }, read, now);
      const moved = reason === 'tap_moved';
      add({ key: runKey('connection'), kind: 'connection', group: 'connection', item: named,
        what: moved ? `taps ${list(evidence.to || [])} (the drawings: ${list(evidence.from || [])})` : `${endWord(s1)} / ${endWord(e1)} (the engine read ${endWord(a.start)} / ${endWord(a.end)})`,
        sub: moved ? 'The branch taps another duct than the drawings show.' : 'Left out as a reading fix: a connection the engine made or missed, put right by hand. Mark it a change if the shop changed it.',
        auto: moved, at: middle(G[0].pts), items: pick });
    }
    // heights set by hand (a contract drawing gives none, as a rule)
    if (!J.length && G.some((r) => r.fixedZ) && JSON.stringify(a.segs.map((s) => s.z)) !== JSON.stringify(G.flatMap((r) => r.segs.map((s) => s.z)))) {
      add({ key: runKey('height'), kind: 'height', group: 'height', item: named, what: 'heights set by hand',
        sub: 'Left out: the contract drawings give no heights here. Mark it a change if yours do.', auto: false, at: middle(G[0].pts), items: pick });
    }
  }
  // lines drawn on the shop drawing (a copy of one too)
  for (const r of drawn) {
    const copy = /-copy\d*$/.exec(r.id) ? r.id.replace(/-copy\d*$/, '') : null;
    add({ key: `added|${r.id}`, kind: 'line-drawn', group: 'added', item: r.id,
      what: `added (${sizesOf([r]).join(' > ')} ${sysWord(r.sys)} duct, ${fmt(polyLen(r.pts))})`,
      sub: copy ? `A copy of ${copy}, drawn on the shop drawing.` : 'Drawn on the shop drawing; the contract drawings have no such duct. Mark it a reading fix if they do and the engine missed it.',
      auto: true, at: middle(r.pts), items: [itemKey('run', r.id)] });
  }

  // ---------------------------------------------------------------- boxes, air devices, runouts, collars
  const VN = new Map((now.vavs || []).map((v) => [v.tag, v])), TN = new Map((now.terminals || []).map((t) => [t.tag, t]));
  const VR = new Map((read.vavs || []).map((v) => [v.tag, v])), TR = new Map((read.terminals || []).map((t) => [t.tag, t]));
  for (const it of corrections(read, now).items) {
    const tag = it.item;
    const box = it.kind.startsWith('box-'), dev = it.kind.startsWith('device-');
    if (box || dev) {
      const how = it.kind.slice(it.kind.indexOf('-') + 1);
      const x = box ? (VN.get(tag) || VR.get(tag)) : (TN.get(tag) || TR.get(tag));
      const d = how === 'moved' ? dist(it.before, it.after) : 0;
      add({ key: `${it.kind}|${tag}`, kind: it.kind, group: box ? 'box' : 'device', item: tag,
        what: how === 'moved' ? `moved ${fmt(d)}` : how === 'added' ? 'added' : 'taken out',
        sub: how === 'moved' ? `It sits ${fmt(d)} from where the drawings show it.` : how === 'added' ? 'On the shop drawing, not on the contract drawings.' : 'On the contract drawings, not on the shop drawing.',
        auto: true, at: how === 'moved' ? it.after : x?.xy || null, items: how === 'deleted' ? [] : [itemKey(box ? 'vav' : 'terminal', tag)] });
    } else if (it.kind === 'system' && TR.has(tag)) {
      add({ key: `system|${tag}`, kind: 'system', group: 'system', item: tag, what: `is ${sysWord(it.after)} (the engine read ${sysWord(it.before)})`,
        sub: 'Left out as a reading fix: an air device\'s service is the schedule\'s, so this put right what the engine read.', auto: false, at: TN.get(tag)?.xy || null, items: [itemKey('terminal', tag)] });
    } else if (it.kind === 'feed') {
      const fa = it.before, fb = it.after;
      const other = (fa?.run || null) !== (fb?.run || null);
      add({ key: `feed|${tag}`, kind: 'feed', group: 'runout', item: tag,
        what: other ? `fed from ${fb?.run || 'nothing'} (the drawings: ${fa?.run || 'nothing'})` : `runout redrawn on ${fb?.run || '?'}`,
        sub: other ? 'Its runout comes off another duct than the drawings show.' : 'Left out: its runout drawn again off the same duct. Mark it a change if it matters.',
        auto: other, at: TN.get(tag)?.xy || null, items: TN.has(tag) ? [itemKey('terminal', tag)] : [] });
    } else if (it.kind === 'flex') {
      const off = /taken off/.test(it.what);
      add({ key: `flex|${tag}`, kind: 'flex', group: 'runout', item: tag, what: off ? 'flex taken off (hard duct to it)' : 'flex put on its runout',
        sub: off ? 'The drawings show flex to it; the shop drawing runs hard duct.' : 'Flex the drawings do not show.', auto: true, at: TN.get(tag)?.xy || null, items: TN.has(tag) ? [itemKey('terminal', tag)] : [] });
    } else if (it.kind === 'collar') {
      const what = !it.before && it.after ? `collar put on ${it.after.run}` : it.before && it.after ? `collar moved from ${it.before.run} to ${it.after.run}` : /on (\S+) taken off/.exec(it.what) ? `collar on ${/on (\S+) taken off/.exec(it.what)[1]} taken off` : 'collar taken off';
      add({ key: `collar|${tag}`, kind: 'collar', group: 'runout', item: tag, what, sub: 'Its collar is not where the drawings show it.', auto: true, at: TN.get(tag)?.xy || null, items: TN.has(tag) ? [itemKey('terminal', tag)] : [] });
    }
  }

  rows.sort((x, y) => (GROUP_AT.get(x.group) - GROUP_AT.get(y.group)) || natural(x.item, y.item) || natural(x.key, y.key));
  let changes = 0, fixes = 0;
  for (const r of rows) {
    r.change = typeof marks[r.key] === 'boolean' ? marks[r.key] : r.auto;
    r.why = typeof why[r.key] === 'string' ? why[r.key] : '';
    if (r.change) changes++; else fixes++;
  }
  return { rows, changes, fixes };
}

/** The first duct plan of the sheets showing a plan point: sheets [{ id, views: [{ id, box: [x0, y0, x1, y1] }] }]. */
export function whereOn(sheets, at) {
  if (!at) return null;
  for (const s of sheets || []) for (const v of s.views || []) {
    const b = v.box;
    if (Array.isArray(b) && at[0] >= b[0] && at[0] <= b[2] && at[1] >= b[1] && at[1] <= b[3]) return { sheet: s.id, view: v.id };
  }
  return null;
}

/** The changes (not the reading fixes), numbered. */
const numbered = (rows) => rows.filter((r) => r.change).map((r, i) => ({ ...r, no: i + 1 }));

/** The list for a submittal letter or an RFI. */
export function changesText(rows) {
  const L = numbered(rows);
  if (!L.length) return `${CHANGES_TITLE}\nNone.\n`;
  return `${CHANGES_TITLE}\n${L.map((r) => `${r.no}. ${r.item}: ${r.what}.${r.why ? ` Reason: ${r.why.replace(/\s+/g, ' ').trim()}` : ''}`).join('\n')}\n`;
}

/** The same as CSV (No., Item, Change, Reason). */
export function changesCsv(rows) {
  const q = (s) => (/[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  return `No.,Item,Change,Reason\n${numbered(rows).map((r) => [r.no, r.item, cap(r.what), r.why.replace(/\s+/g, ' ').trim()].map(q).join(',')).join('\n')}${numbered(rows).length ? '\n' : ''}`;
}

/** The sheet table's rows. */
export function changesTable(rows) {
  return numbered(rows).map((r) => ({ no: String(r.no), item: r.item, change: cap(r.what), reason: r.why.replace(/\s+/g, ' ').trim() }));
}
