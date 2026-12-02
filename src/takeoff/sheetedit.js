// Edits for update B2 of the round "fix it on the sheet" (0.71.0: stretch and move duct, MODIFY tools on a duct
// plan): Mirror, Trim/Extend to Corner, Trim/Extend to a duct, Align, Array, and the pins that keep what is pinned where
// it is. Each one an edit of the takeoff job (edit.js's: { ok, why, made, gone }), made through TakeoffModify.apply (one
// undo step, checked, heights worked out). Pure (Node-tested): no DOM.
//
//   mirrorPoint(p, a, b) -> [x, y]               p mirrored across the line through a and b
//   mirrorLines(job, runIds, a, b)                mirrored copies of whole duct lines (Mirror with Copy on)
//   lineCross(a0, a1, b0, b1) -> [x, y] | null    where two lines (through those points) cross
//   trimToCorner(job, A, B)                      A, B: { run, seg } a straight of each of two lines: each line's end
//                                                 nearer the corner is carried to (or cut back to) where the two
//                                                 straights' center lines cross, and an elbow joins them there (TR)
//   extendToDuct(job, E, T)                      E: { run, seg } a line's end straight, T: { run, seg } another duct's
//                                                 straight: E's line runs on along its own line onto T and taps on (or is
//                                                 cut back to it)
//   alignShift(ref, line) -> { v } | { why }      ref, line: { a, b } two lines, plan inches: the move square to `line`
//                                                 that puts it on `ref` (they must run the same way, within 2°)
//   arrayOffsets(d, n, { last }) -> [[dx, dy]]    n - 1 offsets for an array: d apart (last: d is the whole span)
//   arrayLines(job, runIds, offs)                 copies of whole duct lines at each offset
//   arrayDevices(job, tags, offs)                 copies of air devices at each offset (type, CFM, system), unfed
//   pinnedMoved(before, after, { rename }) -> [name]   what is pinned that an edit moved, turned or took out (rename: a
//                                                 line's new name, when the edit renamed it - another system)
//   setPinned(job, refs, on)                      pin or unpin lines, air devices, boxes and units
import { pasteLines, connect, EXTENDS, addDevice } from './edit.js';

const EPS = 1e-9;
const COS2 = Math.cos((2 * Math.PI) / 180);
const fail = (why) => ({ ok: false, why, made: [], gone: [] });
const done = (extra = {}) => ({ ok: true, made: [], gone: [], ...extra });
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a); return l > EPS ? [a[0] / l, a[1] / l] : null; };
const runOf = (job, id) => job.runs.find((r) => r.id === id) || null;
const MAX_IN = 120000;

/** See the header. */
export function mirrorPoint(p, a, b) {
  const u = unit(sub(b, a));
  if (!u) return [p[0], p[1]];
  const v = sub(p, a), t = v[0] * u[0] + v[1] * u[1];
  const f = [a[0] + u[0] * t, a[1] + u[1] * t];
  return [2 * f[0] - p[0], 2 * f[1] - p[1]];
}

/** See the header. */
export function mirrorLines(job, runIds, a, b) {
  if (!a || !b || len(sub(b, a)) < 1) return fail('Pick the line to mirror about (or draw it: two points apart)');
  const runs = runIds.map((id) => runOf(job, id)).filter(Boolean).map((r) => JSON.parse(JSON.stringify(r)));
  if (!runs.length) return fail('Pick whole duct lines to mirror (Tab picks a whole line)');
  for (const r of runs) {
    r.pts = r.pts.map((p) => [...mirrorPoint(p, a, b), ...p.slice(2)]);
    if (r.acc) r.acc = r.acc.map((x) => (x.xy ? { ...x, xy: mirrorPoint(x.xy, a, b) } : { ...x }));
  }
  // (on top of itself - a line mirrored about its own center line - is no copy)
  const same = runs.every((r) => { const o = runOf(job, r.id); return o && o.pts.every((p, i) => len(sub(p, r.pts[i])) < 0.5); });
  if (same) return fail('Mirrored about its own center line, the copy would be on top of the line: pick another line to mirror about');
  return pasteLines(job, runs, [0, 0, 0]);
}

/** See the header. */
export function lineCross(a0, a1, b0, b1) {
  const u = sub(a1, a0), v = sub(b1, b0);
  const den = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(den) < EPS * Math.max(1, len(u) * len(v))) return null;
  const w = sub(b0, a0);
  const t = (w[0] * v[1] - w[1] * v[0]) / den;
  return [a0[0] + u[0] * t, a0[1] + u[1] * t];
}

/** The end of a line whose straight `seg` is at it, nearer point X: 'start' | 'end' | null (the straight is inside). */
function endAt(r, seg, X) {
  const n = r.segs.length;
  const ends = [seg === 0 ? 'start' : null, seg === n - 1 ? 'end' : null].filter(Boolean);
  if (!ends.length) return null;
  if (ends.length === 1) return ends[0];
  const a = r.pts[0], b = r.pts[r.pts.length - 1];
  return len(sub(a, X)) <= len(sub(b, X)) ? 'start' : 'end';
}

/** Carry a line's end to point X along its own straight (longer or shorter); a refusal in words, or null. */
function endTo(r, which, X) {
  const n = r.pts.length;
  const i = which === 'start' ? 0 : n - 1, k = which === 'start' ? 1 : n - 2;
  const before = unit(sub(r.pts[i], r.pts[k]));
  const after = unit(sub(X, r.pts[k]));
  if (!after || len(sub(X, r.pts[k])) < 1) return `${r.id} would be cut back to nothing`;
  if (before[0] * after[0] + before[1] * after[1] < 0.999) return `${r.id} would have to turn back on itself`;
  r.pts[i] = [X[0], X[1], ...r.pts[i].slice(2)];
  return null;
}

/** See the header. */
export function trimToCorner(job, A, B) {
  const ra = runOf(job, A?.run), rb = runOf(job, B?.run);
  if (!ra || !rb) return fail('Click two duct lines: the straights to join at their corner');
  if (ra === rb) return fail('Click two different duct lines');
  const a0 = ra.pts[A.seg], a1 = ra.pts[A.seg + 1], b0 = rb.pts[B.seg], b1 = rb.pts[B.seg + 1];
  if (!a0 || !a1 || !b0 || !b1) return fail('Click on a straight of each line');
  const X = lineCross(a0, a1, b0, b1);
  if (!X || len(sub(X, a0)) > MAX_IN) return fail(`${ra.id} and ${rb.id} run side by side: they never meet`);
  const wa = endAt(ra, A.seg, X), wb = endAt(rb, B.seg, X);
  if (!wa || !wb) return fail(`Click the straight at the end of each line: ${!wa ? ra.id : rb.id}'s is in the middle of its line`);
  for (const [r, w] of [[ra, wa], [rb, wb]]) if (!EXTENDS.has(r[w].k)) return fail(`${r.id}'s ${w} is connected: disconnect it first`);
  // the turn there: an elbow of 90° at most
  const da = unit(sub(X, wa === 'start' ? ra.pts[1] : ra.pts[ra.pts.length - 2]));
  const db = unit(sub(wb === 'start' ? rb.pts[1] : rb.pts[rb.pts.length - 2], X));
  if (!da || !db) return fail('The corner is on the end of a duct: pick straights that cross away from their ends');
  const turn = (Math.acos(Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1]))) * 180) / Math.PI;
  if (turn > 90 + 1e-6) return fail(`That needs an elbow of ${Math.round(turn)}° (90° at most)`);
  const why = endTo(ra, wa, X) || endTo(rb, wb, X);
  if (why) return fail(why);
  return connect(job, { run: ra.id, which: wa }, { run: rb.id, which: wb });
}

/** See the header. */
export function extendToDuct(job, E, T) {
  const re = runOf(job, E?.run), rt = runOf(job, T?.run);
  if (!re || !rt) return fail('Click the duct to run onto, then the duct line to carry to it');
  if (re === rt) return fail('Click two different duct lines');
  const t0 = rt.pts[T.seg], t1 = rt.pts[T.seg + 1], e0 = re.pts[E.seg], e1 = re.pts[E.seg + 1];
  if (!t0 || !t1 || !e0 || !e1) return fail('Click on a straight of each duct');
  const X = lineCross(e0, e1, t0, t1);
  if (!X) return fail(`${re.id} runs alongside ${rt.id}: it never meets it`);
  const w = endAt(re, E.seg, X);
  if (!w) return fail(`Click the straight at the end of ${re.id}`);
  if (!EXTENDS.has(re[w].k)) return fail(`${re.id}'s ${w} is connected: disconnect it first`);
  // onto T's straight itself, not the line it is on beyond its ends
  const u = sub(t1, t0), s = ((X[0] - t0[0]) * u[0] + (X[1] - t0[1]) * u[1]) / Math.max(EPS, u[0] * u[0] + u[1] * u[1]);
  if (s < 0 || s > 1) return fail(`${re.id}'s line misses that straight of ${rt.id}: pick the one it would run onto`);
  const why = endTo(re, w, X);
  if (why) return fail(why);
  return connect(job, { run: re.id, which: w }, { run: rt.id, point: X });
}

/** See the header. */
export function alignShift(ref, line) {
  const ur = unit(sub(ref.b, ref.a)), ul = unit(sub(line.b, line.a));
  if (!ur || !ul) return { why: 'Pick two lines' };
  if (Math.abs(ur[0] * ul[0] + ur[1] * ul[1]) < COS2) return { why: 'Those two lines do not run the same way: Align lines up lines that are parallel' };
  // the line's distance off the reference, square to it
  const n = [-ur[1], ur[0]];
  const d = (line.a[0] - ref.a[0]) * n[0] + (line.a[1] - ref.a[1]) * n[1];
  return { v: [-n[0] * d, -n[1] * d] };
}

/** See the header. */
export function arrayOffsets(d, n, { last = false } = {}) {
  const k = Math.max(1, Math.round(n));
  const step = last && k > 1 ? [d[0] / (k - 1), d[1] / (k - 1)] : d;
  const out = [];
  for (let i = 1; i < k; i++) out.push([step[0] * i, step[1] * i]);
  return out;
}

/** See the header. */
export function arrayLines(job, runIds, offs) {
  if (!offs.length) return fail('Two or more in the array: type how many');
  if (offs.some((o) => len(o) < 1)) return fail('Say how far apart: copies on top of each other are two ducts in one place');
  const runs = runIds.map((id) => runOf(job, id)).filter(Boolean).map((r) => JSON.parse(JSON.stringify(r)));
  if (!runs.length) return fail('Pick whole duct lines (Tab picks a whole line) or air devices to array');
  const made = [];
  for (const o of offs) {
    const res = pasteLines(job, runs, [o[0], o[1], 0]);
    if (!res.ok) return res;
    made.push(...res.made);
  }
  return done({ made });
}

/** See the header. */
export function arrayDevices(job, tags, offs) {
  if (!offs.length) return fail('Two or more in the array: type how many');
  if (offs.some((o) => len(o) < 1)) return fail('Say how far apart: copies on top of each other are two in one place');
  const devs = tags.map((t) => job.terminals.find((x) => x.tag === t)).filter(Boolean);
  if (!devs.length) return fail('Pick air devices or whole duct lines to array');
  const made = [];
  for (const o of offs) {
    for (const t of devs) {
      const res = addDevice(job, { type: t.type || null, xy: [t.xy[0] + o[0], t.xy[1] + o[1]], cfm: t.cfm ?? null, sys: t.sys });
      if (!res.ok) return res;
      if (res.tag) made.push(res.tag);
      const n = job.terminals.find((x) => x.tag === res.tag);
      if (n && t.rot) n.rot = t.rot;
    }
  }
  return done({ tags: made });
}

const sig = (x) => JSON.stringify(x ?? null);

/** See the header. */
export function pinnedMoved(before, after, { rename = (id) => id } = {}) {
  const out = [];
  for (const r of before?.runs || []) {
    if (!r.pinned) continue;
    const id = rename(r.id);
    const n = (after?.runs || []).find((x) => x.id === id);
    if (!n || sig(n.pts.map((p) => p.slice(0, 2))) !== sig(r.pts.map((p) => p.slice(0, 2)))) out.push(r.id);
  }
  const placed = [['terminals', 'tag', (x) => [x.xy, x.rot ?? 0]], ['vavs', 'tag', (x) => [x.xy, x.dir ?? null]], ['equipment', 'tag', (x) => [x.xy, x.dir ?? null, x.rot ?? 0]]];
  for (const [list, key, at] of placed) {
    for (const x of before?.[list] || []) {
      if (!x.pinned) continue;
      const n = (after?.[list] || []).find((y) => y[key] === x[key]);
      if (!n || sig(at(n)) !== sig(at(x))) out.push(x[key]);
    }
  }
  return out;
}

/** See the header. */
export function setPinned(job, refs, on) {
  const hit = new Set();
  for (const ref of refs || []) {
    if (ref.run) { const r = runOf(job, ref.run); if (r) { if (on) r.pinned = true; else delete r.pinned; hit.add(r.id); } continue; }
    const [list, tag] = ref.terminal ? ['terminals', ref.terminal] : ref.vav ? ['vavs', ref.vav] : ref.equipment ? ['equipment', ref.equipment] : [null, null];
    const x = list && (job[list] || []).find((y) => y.tag === tag);
    if (x) { if (on) x.pinned = true; else delete x.pinned; hit.add(tag); }
  }
  if (!hit.size) return fail('Pick duct, air devices, boxes or units to pin');
  return done({ pinned: [...hit] });
}
