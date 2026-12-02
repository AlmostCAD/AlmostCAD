// ANIMATION storyboards: what the design does over time — the camera moving from view to view, components and bodies
// moving and turning, the design exploding and collapsing, things shown and hidden or faded — as actions along a time bar.
// Several storyboards per design, kept with it (doc.data.animation). Pure (no DOM, no three.js): the records, what the
// design looks like at a time (evalStoryboard), the auto-explode of one level or all levels, and the words.
//
//   doc.data.animation = { storyboards: [Storyboard], current: id }
//   Storyboard = { id, name, startView: View | null, actions: [Action] }
//   Action = { id, kind, start (s), dur (s), targets: [{kind: 'body' | 'comp', id}], ... }
//     view        cam: View                           the camera moves from where it was to this view
//     transform   move [dx, dy, dz] (in), axis [x, y, z], deg, pivot [x, y, z]   moved and turned about the pivot
//     explode     offsets {bodyId: [dx, dy, dz]}, level 'one' | 'all', collapse   pulled apart (collapse: put back)
//     visibility  show (true / false)                 shown or hidden at its start
//     opacity     to (0..1)                           faded from what it was to this
//   View = { target [x, y, z], q [x, y, z, w] (the camera's turn), dist, ortho }
//
// Times: seconds, kept to 0.01 s; a storyboard runs as long as its last action ends.
import { autoExplode } from '../motion/explode.js';
import DEF from '../render/data/render-defaults.json' with { type: 'json' };

export const ACTION_KINDS = Object.freeze(['view', 'transform', 'explode', 'visibility', 'opacity']);
export const SB = DEF.storyboard;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, lo, hi, fb) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
const vec3 = (v, fb = [0, 0, 0]) => (Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? v.map(Number) : fb);
const vec4 = (v) => (Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) ? v.map(Number) : null);
const idOk = (v) => typeof v === 'string' && ID.test(v);

/** A camera view as kept (null when it is not one). */
export function cleanView(v) {
  if (!v || typeof v !== 'object') return null;
  const q = vec4(v.q);
  const target = vec3(v.target, null);
  const dist = num(v.dist, 1e-4, 1e7, null);
  if (!q || !target || dist === null) return null;
  const n = Math.hypot(...q) || 1;
  return { target, q: q.map((x) => x / n), dist, ortho: !!v.ortho };
}

function cleanTargets(list) {
  const out = [];
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || (t.kind !== 'body' && t.kind !== 'comp') || typeof t.id !== 'string' || !t.id || t.id === '__proto__') continue;
    if (!out.some((x) => x.kind === t.kind && x.id === t.id)) out.push({ kind: t.kind, id: t.id });
  }
  return out;
}

/** One action with every field it needs (null when it is not one). */
export function cleanAction(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const a = Object.fromEntries(Object.entries(raw));   // own fields only
  if (!ACTION_KINDS.includes(a.kind)) return null;
  const out = {
    id: idOk(a.id) ? a.id : 'act',
    kind: a.kind,
    start: r2(num(a.start, 0, SB.maxSeconds, 0)),
    dur: a.kind === 'visibility' ? 0 : r2(num(a.dur, 0, SB.maxSeconds, SB.actionSeconds)),
    targets: cleanTargets(a.targets),
  };
  if (a.kind === 'view') {
    const cam = cleanView(a.cam);
    if (!cam) return null;
    out.cam = cam;
    out.targets = [];
  } else if (a.kind === 'transform') {
    out.move = vec3(a.move);
    const ax = vec3(a.axis, [0, 0, 1]);
    const n = Math.hypot(...ax);
    out.axis = n > 1e-9 ? ax.map((x) => x / n) : [0, 0, 1];
    out.deg = num(a.deg, -36000, 36000, 0);
    out.pivot = vec3(a.pivot);
    if (!out.targets.length) return null;
  } else if (a.kind === 'explode') {
    const offsets = {};
    for (const [id, v] of Object.entries(a.offsets && typeof a.offsets === 'object' ? a.offsets : {})) {
      if (id === '__proto__') continue;
      const w = vec3(v, null);
      if (w && w.some((x) => Math.abs(x) > 1e-9)) offsets[id] = w;
    }
    out.offsets = offsets;
    out.level = a.level === 'one' ? 'one' : 'all';
    out.collapse = !!a.collapse;
    out.targets = [];
  } else if (a.kind === 'visibility') {
    out.show = a.show !== false;
    if (!out.targets.length) return null;
  } else if (a.kind === 'opacity') {
    out.to = num(a.to, 0, 1, 0.3);
    if (!out.targets.length) return null;
  }
  return out;
}

export function cleanStoryboard(s) {
  if (!s || typeof s !== 'object') return null;
  const actions = [];
  const seen = new Set();
  for (const a of Array.isArray(s.actions) ? s.actions : []) {
    const c = cleanAction(a);
    if (!c) continue;
    let id = c.id, k = 2;
    while (seen.has(id)) id = `${c.id}-${k++}`;
    seen.add(id);
    actions.push({ ...c, id });
  }
  return {
    id: idOk(s.id) ? s.id : 'sb',
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 80) : 'Storyboard',
    startView: cleanView(s.startView),
    actions,
  };
}

/** The design's animation, cleaned: {storyboards, current} (none: one empty list). */
export function cleanAnimation(o) {
  const list = [];
  const seen = new Set();
  for (const s of Array.isArray(o?.storyboards) ? o.storyboards : []) {
    const c = cleanStoryboard(s);
    if (!c) continue;
    let id = c.id, k = 2;
    while (seen.has(id)) id = `${c.id}-${k++}`;
    seen.add(id);
    list.push({ ...c, id });
  }
  const current = list.some((s) => s.id === o?.current) ? o.current : list[0]?.id ?? null;
  return { storyboards: list, current };
}

export function nextStoryboardName(list) {
  const used = new Set((list || []).map((s) => s.name));
  for (let i = 1; ; i++) if (!used.has(`Storyboard${i}`)) return `Storyboard${i}`;
}

/** How long a storyboard runs (seconds): when its last action ends. */
export const duration = (sb) => r2(Math.max(0, ...(sb?.actions || []).map((a) => a.start + a.dur)));

/** The time bar's length: the storyboard and some room after it to add the next action (at least 5 s). */
export const barSeconds = (sb) => Math.max(5, Math.ceil(duration(sb) + 2));

/** An eased fraction of an action at time t (0 before it, 1 after it; visibility: a step at its start). */
export function fractionAt(a, t, ease = true) {
  if (t < a.start) return 0;
  if (!(a.dur > 0) || t >= a.start + a.dur) return 1;
  const u = (t - a.start) / a.dur;
  return ease ? u * u * (3 - 2 * u) : u;
}

// ------------------------------------------------------------------ 4 x 4 (column-major, as three.js)
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul4(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = v;
  }
  return o;
}
const T4 = (t) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
function R4(axis, rad) {
  const [x, y, z] = axis, c = Math.cos(rad), s = Math.sin(rad), C = 1 - c;
  return [
    c + x * x * C, y * x * C + z * s, z * x * C - y * s, 0,
    x * y * C - z * s, c + y * y * C, z * y * C + x * s, 0,
    x * z * C + y * s, y * z * C - x * s, c + z * z * C, 0,
    0, 0, 0, 1,
  ];
}
export const apply4 = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
export const isIdentity = (m) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-12);

/** The transform an action has done by fraction f: turned about its pivot, then moved. */
export function transformAt(a, f) {
  const R = Math.abs(a.deg) > 1e-12 ? mul4(T4(a.pivot), mul4(R4(a.axis, (a.deg * f * Math.PI) / 180), T4(a.pivot.map((v) => -v)))) : I4();
  return mul4(T4(a.move.map((v) => v * f)), R);
}

// ------------------------------------------------------------------ the camera between views
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb = d < 0 ? b.map((v) => -v) : b;
  d = Math.abs(d);
  if (d > 0.9995) { const q = a.map((v, i) => v + (bb[i] - v) * t); const n = Math.hypot(...q) || 1; return q.map((v) => v / n); }
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
  const ka = Math.sin((1 - t) * th) / s, kb = Math.sin(t * th) / s;
  return a.map((v, i) => v * ka + bb[i] * kb);
}
export function lerpView(a, b, f) {
  if (!a) return b;
  if (!b) return a;
  return {
    target: a.target.map((v, i) => v + (b.target[i] - v) * f),
    q: slerp(a.q, b.q, f),
    dist: a.dist * (b.dist / a.dist) ** f,
    ortho: f < 0.5 ? a.ortho : b.ortho,
  };
}

/** Actions in the order they act: by start, then as listed. */
export const ordered = (sb) => (sb?.actions || []).map((a, i) => ({ a, i })).sort((x, y) => x.a.start - y.a.start || x.i - y.i).map((x) => x.a);

/**
 * The design at time t: {poses: Map(bodyId -> 4x4 from where it sits), hidden: Set, opacity: Map(bodyId -> 0..1),
 * camera: View | null}. bodiesOf(target) -> the body ids a target stands for (a component's bodies, inside ones too).
 */
export function evalStoryboard(sb, t, { bodiesOf = (tg) => (tg.kind === 'body' ? [tg.id] : []) } = {}) {
  const poses = new Map(), hidden = new Set(), opacity = new Map();
  let camera = sb?.startView || null;
  const ids = (a) => [...new Set(a.targets.flatMap((tg) => bodiesOf(tg) || []))];
  for (const a of ordered(sb)) {
    if (t < a.start) continue;
    const f = fractionAt(a, t, a.kind !== 'opacity');
    if (a.kind === 'view') camera = lerpView(camera, a.cam, f);
    else if (a.kind === 'transform') {
      const M = transformAt(a, f);
      for (const id of ids(a)) poses.set(id, mul4(M, poses.get(id) || I4()));
    } else if (a.kind === 'explode') {
      for (const [id, off] of Object.entries(a.offsets)) poses.set(id, mul4(T4(off.map((v) => v * f)), poses.get(id) || I4()));
    } else if (a.kind === 'visibility') {
      for (const id of ids(a)) { if (a.show) hidden.delete(id); else hidden.add(id); }
    } else if (a.kind === 'opacity') {
      for (const id of ids(a)) { const was = opacity.get(id) ?? 1; opacity.set(id, was + (a.to - was) * f); }
    }
  }
  for (const [id, m] of poses) if (isIdentity(m)) poses.delete(id);
  for (const [id, v] of opacity) if (v >= 0.999) opacity.delete(id);
  return { poses, hidden, opacity, camera };
}

// ------------------------------------------------------------------ auto explode
/**
 * Auto explode: where each body goes, fully apart ({bodyId: [dx, dy, dz]} inches). level 'all': every body on its own
 * (autoExplode, screws out of their holes); 'one': each top-level component goes as one piece and each body of the top
 * level on its own. bodies: [{id, kind, bbox, meta?, axis?}] (shown now, where they show); topOf(bodyId) -> the top-level
 * component it is in, or null.
 */
export function explodeOffsets(bodies, { level = 'all', topOf = () => null } = {}) {
  if (level === 'all') return autoExplode(bodies);
  const pieces = new Map();
  for (const b of bodies) {
    const top = topOf(b.id);
    const key = top ? `comp:${top}` : b.id;
    let p = pieces.get(key);
    if (!p) pieces.set(key, (p = { id: key, kind: top ? 'body' : b.kind, members: [], boxes: [], meta: top ? undefined : b.meta, axis: top ? undefined : b.axis }));
    p.members.push(b.id);
    p.boxes.push(b.bbox);
  }
  const list = [...pieces.values()].map((p) => ({
    id: p.id, kind: p.kind, meta: p.meta, axis: p.axis,
    bbox: { min: [0, 1, 2].map((i) => Math.min(...p.boxes.map((x) => x.min[i]))), max: [0, 1, 2].map((i) => Math.max(...p.boxes.map((x) => x.max[i]))) },
  }));
  const off = autoExplode(list);
  const out = {};
  for (const p of pieces.values()) { const o = off[p.id]; if (o && o.some((v) => Math.abs(v) > 1e-9)) for (const m of p.members) out[m] = o.slice(); }
  return out;
}

// ------------------------------------------------------------------ words
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** An action's words on its bar and in the tool: "Move Bracket", "Explode all levels", "Camera". */
export function actionLabel(a, nameOf = (tg) => tg.id) {
  const who = a.targets?.length === 1 ? nameOf(a.targets[0]) : a.targets?.length ? plural(a.targets.length, 'item') : '';
  switch (a.kind) {
    case 'view': return 'Camera';
    case 'transform': {
      const moves = a.move.some((v) => Math.abs(v) > 1e-9), turns = Math.abs(a.deg) > 1e-9;
      return `${moves && turns ? 'Move and turn' : turns ? 'Turn' : 'Move'} ${who}`.trim();
    }
    case 'explode': return a.collapse ? 'Collapse' : `Explode ${a.level === 'one' ? 'one level' : 'all levels'}`;
    case 'visibility': return `${a.show ? 'Show' : 'Hide'} ${who}`.trim();
    case 'opacity': return `Fade ${who} to ${Math.round(a.to * 100)} %`.trim();
    default: return a.kind;
  }
}
/** "0:03.5" for the time bar and the tool. */
export const clockText = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
/** Seconds kept the way a storyboard keeps them (0.01 s). */
export const keepTime = r2;
