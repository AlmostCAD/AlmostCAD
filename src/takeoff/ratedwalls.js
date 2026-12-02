// Rated walls and the dampers where the duct crosses them (0.104.0, CHECK > COORDINATE > Rated Walls; the check kind `rated`).
// A wall with a fire rating (an IFC model's Pset_WallCommon FireRating, read by ifcmesh.js, or a wall the person marks on the
// sheet) that a duct goes through needs a fire damper where it goes through, a smoke barrier a smoke damper, a wall that is both
// a combination damper (or the two). Pure (Node-tested). Written here; no code taken from MutinyBIM. The approach (a duct
// crossing a rated wall needs the damper of its kind at the crossing) follows MutinyBIM's
// packages/bim-pack-mechanical/src/constraints/rated-crossings.ts at 09a0235 (Apache-2.0); how the crossing is found (the
// centerline against the wall's triangles) and how a damper answers it are this file's own.
//
//   parseRating(text, words)      -> { text, minutes, kind: 'fire'|'smoke'|'both', known } | null (not a rated wall)
//   ratedWallsOf(list) / ratedWallsJson(list)   the job's hand marks, read and written (design JSON `rated_walls`)
//   handWall(mark, heights)       a hand mark as a wall: its box as triangles in the takeoff's inches
//   modelWalls(linked, cache)     the rated walls of the models shown, placed in the takeoff's inches
//   ratedWalls(job, model, { standards, linked, built, cache }) -> { walls, crossings, notes }
//   ratedProblems(job, found, { S })  -> check problems, each with `fix` ({ do: 'addDamper', ... } or { refuse: words })
//   DAMPER_FOR   the damper types that satisfy a kind of wall
//
// A crossing: the duct's centerline (a straight, a transition, an accessory a to b; a radius elbow through its arc's
// middle; a mitered one through its corner) cut against the wall's triangles (Moller-Trumbore, 1997); the hits of one line
// at one wall that are near each other are one crossing, the span from its first hit to its last. A damper of the right
// kind in that line whose piece comes within Standards ratedWall.reachIn of the span is the wall's damper.
import { v3 } from './geometry.js';

/** The damper types that satisfy a wall of each kind (jdfittings.js: fire_damper, smoke_damper, fire_smoke_damper). */
export const DAMPER_FOR = Object.freeze({
  fire: ['fire_damper', 'fire_smoke_damper'],
  smoke: ['smoke_damper', 'fire_smoke_damper'],
  both: ['fire_smoke_damper'],   // (a fire damper and a smoke damper both in the span also do: see satisfied())
});
export const DAMPER_WORDS = Object.freeze({ fire_damper: 'fire damper', smoke_damper: 'smoke damper', fire_smoke_damper: 'combination fire / smoke damper' });
/** The damper that goes in when Add Fire Damper puts one in, by the kind of wall. */
export const DAMPER_TO_ADD = Object.freeze({ fire: 'fire_damper', smoke: 'smoke_damper', both: 'fire_smoke_damper' });
const NOT_RATED = /^(none|no|n\/?a|na|nil|-+|—|not rated|unrated|non-?rated|false|0)$/i;

const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : null; };

/**
 * A wall's rating from its FireRating text (and the words of its name and type). "2HR", "1 hour", "90 min", "1-1/2 HR"
 * give minutes; "none", "0", "n/a", "-" mean not rated; any other text is rated with the minutes not known (a warning);
 * "smoke" in the text or "fire wall / smoke barrier / smoke partition" in the words says what kind of wall it is.
 * -> { text, minutes (0 = not given), kind, known } or null.
 */
export function parseRating(text, words = '') {
  const raw = text == null ? '' : String(text).trim();
  const w = String(words || '');
  const isNone = raw !== '' && (NOT_RATED.test(raw) || /^0+(\.0+)?\s*(hr|hrs|hour|hours|h|min|mins|minutes)?\.?$/i.test(raw));
  if (isNone) return null;
  let minutes = 0;
  const hm = raw.match(/(\d+)\s*-\s*(\d+)\s*\/\s*(\d+)\s*(?:hr|hrs|hour|hours|h)\b/i);          // 1-1/2 HR
  const ff = raw.match(/(\d+)\s*\/\s*(\d+)\s*(?:hr|hrs|hour|hours|h)\b/i);                         // 3/4 HR
  const hh = raw.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours|h)\b/i);
  const mm = raw.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes)\b/i);
  if (hm) minutes = (+hm[1] + +hm[2] / +hm[3]) * 60;
  else if (ff) minutes = (+ff[1] / +ff[2]) * 60;
  else if (hh) minutes = +hh[1] * 60;
  else if (mm) minutes = +mm[1];
  minutes = Math.round(minutes);
  const smokeText = /smoke/i.test(raw);
  const barrier = /\b(fire|smoke)\s*[-\s]?(wall|barrier|partition)s?\b/i.exec(w);
  const smokeWords = /\bsmoke\s*[-\s]?(wall|barrier|partition)s?\b/i.test(w);
  const fireWords = /\bfire\s*[-\s]?(wall|barrier|partition)s?\b/i.test(w);
  if (raw === '' && !barrier) return null;
  let kind = 'fire';
  if (smokeText || smokeWords) kind = minutes > 0 || fireWords || /fire/i.test(raw) ? 'both' : 'smoke';
  return { text: raw || (barrier ? barrier[0].toLowerCase() : ''), minutes, kind, known: minutes > 0 };
}

/** A rating in the shop's words: "1 HR", "1-1/2 HR", "45 min", "rating not given". */
export function ratingWords(r) {
  if (!r) return '';
  const m = r.minutes;
  if (!(m > 0)) return 'rating not given';
  if (m % 60 === 0) return `${m / 60} HR`;
  if (m > 60 && m % 30 === 0) return `${Math.floor(m / 60)}-1/2 HR`;
  if (m === 45) return '3/4 HR';
  return m < 60 ? `${m} min` : `${(m / 60).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')} HR`;
}
const kindWords = (k) => (k === 'smoke' ? 'smoke barrier' : k === 'both' ? 'fire and smoke' : 'fire');

// ───────────────────────────── the marks the person makes ─────────────────────────────

/** The job's hand marks from the design JSON: [{ id, a: [x, y], b: [x, y], rating, kind, z0?, z1?, t? }]. */
export function ratedWallsOf(list) {
  if (!Array.isArray(list)) return [];
  const out = [], seen = new Set();
  for (const w of list) {
    if (!w || typeof w !== 'object') continue;
    const a = Array.isArray(w.a) && w.a.length >= 2 && w.a.every((x) => Number.isFinite(+x)) ? [+w.a[0], +w.a[1]] : null;
    const b = Array.isArray(w.b) && w.b.length >= 2 && w.b.every((x) => Number.isFinite(+x)) ? [+w.b[0], +w.b[1]] : null;
    const id = String(w.id ?? '').trim().slice(0, 30);
    if (!a || !b || !id || seen.has(id) || Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) continue;
    seen.add(id);
    const kind = w.kind === 'smoke' || w.kind === 'both' ? w.kind : 'fire';
    const z0 = num(w.z0), z1 = num(w.z1), t = num(w.t);
    out.push({ id, a, b, rating: String(w.rating ?? '').trim().slice(0, 40), kind, ...(w.shown === false ? { shown: false } : {}), ...(z0 != null ? { z0 } : {}), ...(z1 != null ? { z1 } : {}), ...(t != null && t > 0 ? { t } : {}) });
  }
  return out;
}
export const ratedWallsJson = (list) => list.map((w) => ({ id: w.id, a: w.a.slice(), b: w.b.slice(), rating: w.rating, kind: w.kind, ...(w.shown === false ? { shown: false } : {}), ...(w.z0 != null ? { z0: w.z0 } : {}), ...(w.z1 != null ? { z1: w.z1 } : {}), ...(w.t != null ? { t: w.t } : {}) }));

/** A wall's thickness when the mark gives none: a 4 in stud wall with its board (Standards ratedWall.thicknessIn, else this). */
export const DEFAULT_THICKNESS_IN = 6;

/** A hand mark as a wall: the box over its line (thickness t, floor z0 to top z1) as 12 triangles in the takeoff's inches. */
export function handWall(m, heights = {}, standards = {}) {
  const t = m.t ?? standards?.ratedWall?.thicknessIn ?? DEFAULT_THICKNESS_IN;
  const z0 = m.z0 ?? 0, z1 = m.z1 ?? heights.structure ?? heights.levelHeight ?? 168;
  const dx = m.b[0] - m.a[0], dy = m.b[1] - m.a[1], L = Math.hypot(dx, dy);
  const nx = (-dy / L) * (t / 2), ny = (dx / L) * (t / 2);
  const c = [];
  for (const z of [z0, z1]) {
    c.push(m.a[0] + nx, m.a[1] + ny, z, m.b[0] + nx, m.b[1] + ny, z, m.b[0] - nx, m.b[1] - ny, z, m.a[0] - nx, m.a[1] - ny, z);
  }
  // (corners 0-3 on the floor: a+n, b+n, b-n, a-n; 4-7 above)
  const idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return { positions: Float32Array.from(c), indices: Uint32Array.from(idx), box: boxOf(Float32Array.from(c)) };
}

function boxOf(P) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < P.length; k += 3) for (let j = 0; j < 3; j++) { if (P[k + j] < lo[j]) lo[j] = P[k + j]; if (P[k + j] > hi[j]) hi[j] = P[k + j]; }
  return { min: lo, max: hi };
}

/** The models' rated walls (ifcmesh.js `rated`), their triangles placed by each model's matrix (column-major 4x4). */
export function modelWalls(linked = [], cache = null) {
  const out = [];
  for (const md of linked || []) {
    const els = md.prepared?.elements || [];
    const m = md.matrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    els.forEach((e, index) => {
      if (!e.rated?.uncut || e.rated.rated === false) return;
      const ck = cache ? `rw:${md.id}:${md.serial}:${index}:${m.map((v) => Math.round(v * 1e3)).join(',')}` : null;
      let tri = ck ? cache.get(ck) : null;
      if (!tri) {
        const U = e.rated.uncut, P = new Float32Array(U.positions.length);
        for (let k = 0; k < P.length; k += 3) {
          const x = U.positions[k], y = U.positions[k + 1], z = U.positions[k + 2];
          P[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
          P[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
          P[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        }
        tri = { positions: P, indices: U.indices, box: boxOf(P) };
        if (ck) cache.set(ck, tri);
      }
      const rating = { text: e.rated.text, minutes: e.rated.minutes, kind: e.rated.kind, known: e.rated.known };
      out.push({ key: `model:${md.id}:${e.id}`, source: 'model', id: e.name || `Wall ${e.id}`, where: md.name || 'a model', rating, tri, element: { model: md.id, index } });
    });
  }
  return out;
}

/** Every rated wall the checks look at: the models' (rated walls only) and the person's marks. */
export function wallsOf(job, { linked = null, cache = null, standards = {} } = {}) {
  const walls = modelWalls(linked, cache);
  for (const m of job.ratedWalls || []) {
    const p = parseRating(m.rating, m.kind === 'smoke' ? 'smoke barrier' : m.kind === 'both' ? 'fire wall smoke barrier' : '');
    const rating = { text: m.rating, minutes: p?.minutes || 0, kind: m.kind, known: (p?.minutes || 0) > 0 };
    walls.push({ key: `hand:${m.id}`, source: 'hand', id: m.id, where: 'marked by hand', rating, tri: handWall(m, job.heights || {}, standards), mark: m });
  }
  return walls;
}

// ───────────────────────────── the crossings ─────────────────────────────

/** The parameters (0..1) where the segment p0-p1 goes through the triangles, with the wall's box as a first cut. */
function hits(p0, p1, tri) {
  const { positions: P, indices: I, box } = tri;
  const eps = 1e-3;
  for (let j = 0; j < 3; j++) if (Math.max(p0[j], p1[j]) < box.min[j] - eps || Math.min(p0[j], p1[j]) > box.max[j] + eps) return [];
  const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const out = [];
  for (let k = 0; k < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const h = v3.cross(d, e2), det = v3.dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det, s = [p0[0] - P[a], p0[1] - P[a + 1], p0[2] - P[a + 2]];
    const u = f * v3.dot(s, h);
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const q = v3.cross(s, e1), v = f * v3.dot(d, q);
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const t = f * v3.dot(e2, q);
    if (t >= -1e-9 && t <= 1 + 1e-9) out.push(Math.min(1, Math.max(0, t)));
  }
  return out;
}

/** The centerline of a duct piece as 3D segments (null: not duct that carries air through a wall). */
function lineOf(p) {
  switch (p.kind) {
    case 'straight': case 'transition': case 'accessory': return p.a && p.b ? [[p.a, p.b]] : null;
    case 'elbow': {
      if (p.mitered || (!p.start && p.at)) {
        const dA = p.dirA, dB = p.dirB, half = p.half || p.size?.w / 2 || 6;
        return dA && dB && p.at ? [[v3.sub(p.at, v3.mul(dA, half)), p.at], [p.at, v3.add(p.at, v3.mul(dB, half))]] : null;
      }
      if (!p.start || !p.end || !p.center) return null;
      const s = v3.sub(p.start, p.center), e = v3.sub(p.end, p.center), R = v3.len(s), sum = v3.add(s, e), L = v3.len(sum);
      const mid = L > 1e-9 ? v3.add(p.center, v3.mul(sum, R / L)) : p.start;
      return [[p.start, mid], [mid, p.end]];
    }
    default: return null;
  }
}

/** The shortest distance between two segments (clamped closest points). */
function segDist(a0, a1, b0, b1) {
  const u = v3.sub(a1, a0), v = v3.sub(b1, b0), w = v3.sub(a0, b0);
  const A = v3.dot(u, u), B = v3.dot(u, v), C = v3.dot(v, v), D = v3.dot(u, w), E = v3.dot(v, w);
  const den = A * C - B * B;
  let s = den > 1e-12 ? (B * E - C * D) / den : 0;
  s = Math.min(1, Math.max(0, s));
  let t = C > 1e-12 ? (B * s + E) / C : 0;
  if (t < 0) { t = 0; s = A > 1e-12 ? Math.min(1, Math.max(0, -D / A)) : 0; }
  else if (t > 1) { t = 1; s = A > 1e-12 ? Math.min(1, Math.max(0, (B - D) / A)) : 0; }
  const d = v3.sub(v3.add(w, v3.mul(u, s)), v3.mul(v, t));
  return v3.len(d);
}

/**
 * The walls, the crossings, and which crossings have their damper.
 * -> { walls: [wall], crossings: [{ wall, run, sys, label, piece, size, in, out, mid, kind, have: [types], ok, why }], notes: [words] }
 */
export function ratedWalls(job, model, { standards = {}, linked = null, built = null, cache = null } = {}) {
  const minMin = Number.isFinite(standards?.ratedWall?.minMinutes) ? standards.ratedWall.minMinutes : 0;
  const reach = Number.isFinite(standards?.ratedWall?.reachIn) ? standards.ratedWall.reachIn : 0;
  const all = wallsOf(job, { linked, cache, standards });
  const walls = all.filter((w) => !w.rating.known || w.rating.minutes >= minMin);
  const notes = [];
  // a model with walls and none rated: say it (a model from a .rvt file: its walls arrive unrated unless the reader gave a rating)
  for (const md of linked || []) {
    const els = md.prepared?.elements || [];
    const nWall = els.filter((e) => /^IFCWALL/.test(e.ifc)).length;
    if (nWall && !els.some((e) => e.rated?.uncut)) {
      const fromRvt = els.some((e) => e.revit) || /\.rvt$/i.test(md.name || '') || /revit/i.test(md.prepared?.schema || '');
      notes.push({ model: md.id, walls: nWall, text: `${md.name || 'A model'} has ${nWall} wall${nWall === 1 ? '' : 's'} and none has a fire rating${fromRvt ? ' (a model from a .rvt file: the reader gives a wall a rating only from its type)' : ''}` });
    }
  }
  const crossings = [];
  if (!walls.length || !model?.pieces?.length) return { walls: all, crossings, notes };
  const pieces = model.pieces.map((p, index) => ({ p, index })).filter(({ p }) => (!built || built.has(p.key)) && p.run);
  const dampers = pieces.filter(({ p }) => p.kind === 'accessory' && /fire|smoke/.test(p.type || ''));
  for (const w of walls) {
    // every hit of every line, by line
    const byRun = new Map();
    for (const { p, index } of pieces) {
      const segs = lineOf(p);
      if (!segs) continue;
      for (const [s0, s1] of segs) {
        const ts = hits(s0, s1, w.tri);
        for (const t of ts) {
          const pt = [s0[0] + (s1[0] - s0[0]) * t, s0[1] + (s1[1] - s0[1]) * t, s0[2] + (s1[2] - s0[2]) * t];
          if (!byRun.has(p.run)) byRun.set(p.run, []);
          byRun.get(p.run).push({ pt, p, index, s0, s1 });
        }
      }
    }
    for (const [run, list] of byRun) {
      // the hits near each other are one crossing (a line that comes back through the same wall is another)
      const groups = [];
      for (const h of list) {
        const g = groups.find((x) => x.some((y) => v3.dist(y.pt, h.pt) <= 96));
        if (g) g.push(h); else groups.push([h]);
      }
      for (const g of groups) {
        // the span: the two hits furthest apart
        let A = g[0].pt, B = g[0].pt, best = 0;
        for (const x of g) for (const y of g) { const d = v3.dist(x.pt, y.pt); if (d > best) { best = d; A = x.pt; B = y.pt; } }
        const mid = v3.mul(v3.add(A, B), 0.5);
        const host = g.reduce((c, h) => (v3.dist(h.pt, mid) < v3.dist(c.pt, mid) ? h : c), g[0]);
        // (the damper's own centerline goes through the wall too: it is the answer, not a crossing to be answered)
        const have = [];
        for (const { p } of dampers) {
          if (p.run !== run) continue;
          if (segDist(p.a, p.b, A, B) <= reach + 0.5) have.push(p.type);
        }
        const need = w.rating.kind;
        const ok = need === 'both' ? have.includes('fire_smoke_damper') || (have.includes('fire_damper') && have.includes('smoke_damper'))
          : need === 'smoke' ? have.some((t) => t === 'smoke_damper' || t === 'fire_smoke_damper')
            : have.some((t) => t === 'fire_damper' || t === 'fire_smoke_damper');
        if (ok) continue;
        crossings.push({
          wall: w, run, sys: host.p.sys, label: host.p.label || run, piece: host.index, size: host.p.size || host.p.sizeA || null, pieceKind: host.p.kind,
          seg: host.p.seg, in: A, out: B, mid, kind: need, have, ok,
        });
      }
    }
  }
  return { walls: all, crossings, notes };
}

// ───────────────────────────── the problems ─────────────────────────────

const sizeW = (s) => (s ? (s.shape === 'round' ? `${s.w}"` : `${s.w}x${s.d}`) : '');

/**
 * The check's rows: a crossing with no damper (an error for a known rating, a warning for one not given), and a note for
 * a model with walls and none rated. A row's `fix` is what Add Fire Damper does: { do: 'addDamper', run, xy, type } or, when
 * the crossing is not in a straight, { refuse: words }.
 */
export function ratedProblems(job, found, { S = (v) => `${Math.round(v * 10) / 10}"` } = {}) {
  const out = [];
  for (const c of found.crossings) {
    const known = c.wall.rating.known;
    const kindW = c.kind === 'smoke' ? 'smoke damper' : c.kind === 'both' ? 'combination fire / smoke damper' : 'fire damper';
    const size = sizeW(c.size);
    const mid = c.mid;
    const type = DAMPER_TO_ADD[c.kind];
    let fix;
    if (c.pieceKind === 'accessory') fix = { refuse: `The damper at the wall is not the kind it needs: change its Type (PROPERTIES) to a ${DAMPER_WORDS[type]}` };
    else if (c.pieceKind !== 'straight') fix = { refuse: `The wall is at ${c.pieceKind === 'elbow' ? 'an elbow' : 'a transition'}: move the wall or the fitting so a straight crosses it` };
    else {
      const pc = c.piece;
      fix = { do: 'addDamper', run: c.run, piece: pc, xy: [mid[0], mid[1]], z: mid[2], type };
    }
    const rw = known ? `${ratingWords(c.wall.rating)} ${kindWords(c.kind) === 'fire' ? '' : `${kindWords(c.kind)} `}wall`.replace(/\s+/g, ' ') : `rated wall, rating not given`;
    const span = v3.dist(c.in, c.out);
    out.push({
      key: `rated:${c.wall.key}|${c.run}|${Math.round(mid[0])},${Math.round(mid[1])},${Math.round(mid[2])}`, kind: 'rated', sev: known ? 'error' : 'warn',
      text: `${c.label}${size ? ` ${size}` : ''} crosses a ${rw} with no ${kindW}`,
      sub: `${c.wall.source === 'model' ? `Wall in ${c.wall.where}${c.wall.id ? ` (${c.wall.id})` : ''}` : `Wall ${c.wall.id}, marked by hand`}: ${known ? ratingWords(c.wall.rating) : 'rating not given'}${span > 0.5 ? `, ${S(span)} through it` : ''} — ${fix.do ? `${type === 'smoke_damper' ? 'Add Smoke Damper' : type === 'fire_smoke_damper' ? 'Add Combination Fire / Smoke Damper' : 'Add Fire Damper'} puts one in` : 'put the damper in by hand'}`,
      at: [mid[0], mid[1], mid[2]], items: [`run:${c.run}`], pieces: [c.piece], fix, rated: { wall: c.wall.key, kind: c.kind },
    });
  }
  for (const n of found.notes || []) out.push({ key: `rated-note:${n.model}`, kind: 'rated', sev: 'info', text: n.text, sub: 'Nothing to check against: mark a rated wall by hand (CHECK > COORDINATE > Mark Rated Wall…), or set the FireRating on the walls in the model', at: null, items: [] });
  return out;
}
