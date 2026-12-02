// Regeneration orchestrator (main thread): walks the timeline, solves sketches, resolves features,
// drives the worker, and collects per-feature status + per-sketch data (frames, regions).
import { solveSketch } from '../sketch/solver.js';
import { findRegions } from '../sketch/profiles.js';
import { profileCurves } from '../sketch/model.js';
import { resolveFeature } from './resolve.js';
import { applyProjections } from '../sketch/project.js';
import { pickMessage } from './pickwords.js';

/**
 * (0.103.0) The steps whose picks follow their faces by name (solids and sheet metal), and where in each
 * step its picks are. A pick here that has no name yet (a design saved before 0.103.0) is given one after the design's
 * first rebuild, found by its shape as it always was (learnNames).
 */
/**
 * (0.118.0 B7) The regenerator's engine calls: the rebuild after a new engine starts is a regeneration, so its calls
 * must not wait for the rebuild to be done (KernelClient.callForRebuild); a regeneration started by a change waits for
 * a rebuild before it runs (App.regenerate). A stand-in kernel (tests, version compare) has only call.
 */
const kcall = (k, method, args) => (k.callForRebuild ? k.callForRebuild(method, args) : k.call(method, args));

const NAMED_STEPS = new Set(['extrude', 'revolve', 'fillet', 'chamfer', 'shell', 'presspull', 'move', 'cplane', 'caxis', 'mirror', 'pattern', 'coil', 'maxis', 'loft', 'sweep',
  'smFlange', 'smHem', 'smCorner', 'smBend', 'smRip', 'smUnfold', 'smConvert', 'sketch']);
// --- 0.113.0 c113p --- the new steps' face and edge picks follow their faces by name too
for (const t of ['pipe', 'emboss', 'thicken', 'cpoint', 'sphere', 'torus']) NAMED_STEPS.add(t);
// --- end 0.113.0 c113p ---
// --- 0.113.0 c118f --- the surface steps' face and edge picks follow their faces by name
for (const t of ['ruled', 'offsetSurf', 'untrim', 'extend', 'deleteFace']) NAMED_STEPS.add(t);
// --- end 0.113.0 c118f ---

/** The face / edge picks of a step (the objects themselves: a name is written into them). */
export function pickRefs(f) {
  const out = [];
  const isPick = (r) => r && typeof r === 'object' && (r.kind === 'face' || r.kind === 'edge') && r.sig && typeof r.body === 'string';
  const add = (r) => { if (isPick(r)) out.push(r); };
  const fromAxis = (a) => { if (a && (a.kind === 'edge' || a.kind === 'face')) add(a.ref || a); };
  if (!f || !NAMED_STEPS.has(f.type)) return out;
  if (f.type === 'sketch') { if (f.plane?.kind === 'face') add(f.plane.ref || f.plane); return out; }
  for (const k of ['edges', 'faces', 'pathEdges']) for (const r of Array.isArray(f[k]) ? f[k] : []) add(r);
  for (const k of ['face', 'to1', 'to2', 'edge']) add(f[k]);
  for (const s of f.sections || []) add(s.face);
  for (const k of ['axis', 'dir1', 'dir2', 'rotAxis', 'dirAxis']) fromAxis(f[k]);
  for (const k of ['base', 'a', 'b', 'plane']) { const p = f[k]; if (p?.kind === 'face') add(p.ref || p); }
  return out;
}

/** Two runs' options as one: every option of both, true when either says true (full, rebuild ...). */
export function mergeRunOpts(a = {}, b = {}) {
  const m = { ...a, ...b };
  for (const k of Object.keys(m)) if (a[k] === true || b[k] === true) m[k] = true;
  return m;
}

export class Regenerator {
  constructor(app) {
    this.app = app;
    this.sketches = new Map(); // sketchId -> {frame, regions, solve}
    this.status = new Map();   // featureId -> {status, message}
    this.planes = new Map();   // construction plane id -> frame
    this.axes = new Map();
    this.points = new Map(); // 0.113.0 c113p: construction point id -> [x, y, z]
    this.dropped = new Map();  // sketch / construction id -> the step that removed it (Delete Component)
    this.bodyTokens = {};
    this.running = null;
    this.queued = null;
    this.lastIndex = -1;
  }

  get doc() { return this.app.doc; }

  /** Context used by feature resolvers. */
  ctx() { return { doc: this.doc, sketches: this.sketches, planes: this.planes, axes: this.axes, prefs: this.app.prefs }; }

  /** Dimension value lookup for a sketch dimension. */
  dimValue = (d) => {
    const v = this.doc.paramValue(d.param);
    return v;
  };

  /**
   * Regenerate from feature index `from`. Serialized: calls made while a run is going wait for ONE more run that covers
   * them all (from the lowest `from`, their options merged: a true option of any of them stays true, so `full` wins),
   * and each resolves (or rejects) with that run - never with the run that was already going, and a run that failed
   * before never keeps the next one from running (0.112).
   */
  run(from = 0, opts = {}) {
    if (!this.running && !this.queued) return this._start(from, opts);
    if (this.queued) {
      this.queued.from = Math.min(this.queued.from, from);
      this.queued.opts = mergeRunOpts(this.queued.opts, opts);
      return this.queued.promise;
    }
    const q = { from, opts: { ...opts }, promise: null };
    this.queued = q;
    q.promise = this.running.catch(() => {}).then(() => {
      if (this.queued === q) this.queued = null;
      return this._start(q.from, q.opts);
    });
    return q.promise;
  }

  _start(from, opts) {
    const p = this._run(from, opts).finally(() => { if (this.running === p) this.running = null; });
    this.running = p;
    return p;
  }

  async _run(from, opts) {
    const app = this.app, k = app.kernel, doc = this.doc;
    const feats = doc.features;
    const marker = doc.marker;
    from = Math.max(0, Math.min(from, feats.length));
    await kcall(k, 'truncate', { from });
    // sketch data must not outlive its sketch: deleted sketches lose it here, and sketches from `from` on are
    // rebuilt below (suppressed or rolled-back ones get none), so dependents report the missing profile at once
    const live = new Set(feats.slice(0, Math.min(from, marker)).map((f) => f.id));
    for (const id of [...this.sketches.keys()]) if (!live.has(id)) this.sketches.delete(id);
    // sketches / construction removed by a later step (Delete Component): kept only while that step is still in force
    for (const [id, by] of [...this.dropped]) if (!live.has(by)) this.dropped.delete(id);
    for (const id of [...this.status.keys()]) if (!feats.some((f) => f.id === id)) this.status.delete(id);
    for (let i = from; i < feats.length; i++) {
      const f = feats[i];
      if (i >= marker) { this.status.set(f.id, { status: 'rolled' }); continue; }
      if (f.suppressed) {
        await kcall(k, 'evalFeature', { index: i, feature: { id: f.id, type: f.type, suppressed: true } });
        this.status.set(f.id, { status: 'suppressed' });
        continue;
      }
      if (f.type === 'sketch') {
        await this.evalSketch(i, f);
        continue;
      }
      let payload;
      try {
        payload = resolveFeature(this.ctx(), f);
      } catch (e) {
        this.status.set(f.id, { status: 'error', message: e.message || String(e) });
        await kcall(k, 'evalFeature', { index: i, feature: { id: f.id, type: f.type, suppressed: true } });
        continue;
      }
      const r = await kcall(k, 'evalFeature', { index: i, feature: payload });
      // a fillet or chamfer that failed names its edges: faulty = [{ body, i }] in the state before it
      // (its words with the size in this design's length format, as the dialog says them: the timeline and Claude get the same)
      // (0.103.0) a pick that is gone or tied is said in words, with what made it and why it is gone
      const message = this.pickText(f, r, i) || (r.fault && app.faultText ? app.faultText(r) : r.message);
      this.status.set(f.id, { status: r.status, message, result: r.result, ...(r.faulty ? { faulty: r.faulty } : {}), ...(r.lost ? { lost: r.lost } : {}), ...(r.ties ? { ties: r.ties } : {}) });
      // a moved component takes its sketches along (later features read them there); a deleted one takes them away
      for (const [sid, fr] of Object.entries(r.result?.frames || {})) { const sd = this.sketches.get(sid); if (sd) this.sketches.set(sid, { ...sd, frame: fr }); }
      for (const sid of r.result?.dropped || []) { this.sketches.delete(sid); this.dropped.set(sid, f.id); }
    }
    this.lastIndex = marker - 1;
    // (0.103.0) a design just opened: its picks from before names are given theirs, found as they were made
    // (open from the design's opening to its first change: a step the marker reaches later learns then, still unchanged)
    if (this.learn) { try { await this.learnNames(); } catch (e) { console.warn('learn names', e); } }
    await this.refreshDisplay(opts);
    app.emit('regen', { from });
  }

  /** A step's message about its lost or tied picks, in words (null: none). */
  pickText(f, r, at) {
    if (!r?.lost?.length && !r?.ties?.length) return null;
    const doc = this.doc;
    try {
      return pickMessage(doc, f, r, { at, statusOf: (id) => this.status.get(id)?.status, bodyName: (id) => doc.bodyState?.(id)?.name || null });
    } catch (e) { console.warn('pick words', e); return null; }
  }

  /**
   * (0.103.0) Picks with no name (a design saved before 0.103.0): each found by its shape in the state before its step -
   * exactly as the design was made - and given the name it follows from now on. Silent: no undo step, the design is not
   * marked changed (it is saved with the names the next time it is saved).
   */
  async learnNames() {
    const items = [], where = [];
    const feats = this.doc.features;
    for (let i = 0; i < Math.min(feats.length, this.doc.marker); i++) {
      const f = feats[i];
      if (f.suppressed) continue;
      const st = this.status.get(f.id)?.status;
      if (st === 'error' || st === 'rolled') continue;
      const refs = pickRefs(f).filter((r) => r.nm === undefined);
      if (!refs.length) continue;
      items.push({ index: i, refs: refs.map((r) => ({ kind: r.kind, body: r.body, sig: r.sig, ...(r.pm ? { pm: r.pm } : {}) })) });
      where.push(refs);
    }
    if (!items.length) return 0;
    const { names } = await kcall(this.app.kernel, 'nameRefs', { items });
    let n = 0;
    names.forEach((list, k) => list.forEach((nm, j) => { if (nm) { where[k][j].nm = nm; n++; } }));
    return n;
  }

  async evalSketch(i, f) {
    const k = this.app.kernel;
    let frame = null, status = 'ok', message = '';
    try {
      const r = await kcall(k, 'frame', { index: i, plane: f.plane });
      if (!r.frame) {
        // (0.103.0) the face it is on is gone: said in words; the sketch stays where it was
        status = 'error'; message = this.pickText(f, { status: 'error', lost: r.lost || [] }, i) || `Sketch plane: ${r.error || 'the face is gone'}`;
        frame = this.sketches.get(f.id)?.frame || { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
      } else frame = r.frame;
    } catch (e) {
      status = 'error'; message = `Sketch plane: ${e.message}`;
      frame = this.sketches.get(f.id)?.frame || { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
    }
    if (f.sk.proj?.length) {
      try {
        const refs = f.sk.proj.map((pj) => ({ ...pj.ref, key: pj.id }));
        const res = await kcall(k, 'project', { index: i, frame, refs });
        const lost = applyProjections(f.sk, res.curves);
        if (lost) { status = status === 'error' ? status : 'warn'; message = message || `${lost} projected item(s) lost`; }
      } catch (e) { status = 'warn'; message = `Projection: ${e.message}`; }
    }
    let solve = null;
    try {
      solve = solveSketch(f.sk, this.dimValue);
      if (!solve.ok) { status = 'warn'; message = message || 'Sketch has conflicting constraints or dimensions'; }
    } catch (e) {
      status = 'error'; message = `Solve: ${e.message}`;
    }
    let regions = [];
    try { regions = findRegions(profileCurves(f.sk)); } catch (e) { console.warn('regions', e); }
    this.sketches.set(f.id, { frame, regions, solve });
    await kcall(k, 'evalFeature', { index: i, feature: { id: f.id, type: 'sketch', frame, comp: f.comp || null } });
    this.status.set(f.id, { status, message });
  }

  /** Fetch meshes for the final state; reuse unchanged meshes by token. */
  async refreshDisplay(opts = {}) {
    const app = this.app;
    const index = this.doc.marker - 1;
    const res = await kcall(app.kernel, 'display', { index, known: opts.full ? null : this.bodyTokens, quality: app.prefs.meshQuality || 1 });
    this.planes = new Map(res.planes.map((p) => [p.id, p.frame]));
    this.axes = new Map(res.axes.map((a) => [a.id, { o: a.o, d: a.d }]));
    this.points = new Map((res.points || []).map((p) => [p.id, p.p])); // 0.113.0 c113p: construction points
    const tokens = {};
    for (const b of res.bodies) tokens[b.id] = b.token;
    this.bodyTokens = tokens;
    app.applyDisplay(res);
  }
}
