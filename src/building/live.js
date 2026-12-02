// The live building model (0.106.0, part B1 of the drawing tools): the engine's model on the page, drawn into and edited, under
// AlmostCAD's one undo. No screens here; B2 (drawing tools), B3 (editing, PROPERTIES) and B4 (TAKEOFF, IFC, the AI tool) build on it.
// The call-by-call API with examples is B1-API.md; the header of each export says what it takes.
//
//   const live = await createLive({ building, edits, seq })      building: the base (an opened file's, or newBuilding's); edits: the
//       log the design carries (doc.data.building.edits); seq: the design's id counter (doc.data.building.seq)
//   live.run(cmd, label) -> Promise<{ ok: true, entry, ids, changed, removed, words, seq, revision } | { ok: false, message }>
//       cmd: an engine command (units mm), or one of ours: { type: 'steps', commands: [...] } (several, all or none, one undo step)
//       and { type: 'note', id, set: { number?, name? } } (an opened room's number / name: the engine has no write for it).
//       Every call is commandSchema.safeParse + planCommit inside withUpgradePolicy(() => true, ...). A refusal is plain words
//       ({ ok: false, message }), never a throw. `entry` ({ label, cmd }) is what the caller appends to doc.data.building.edits in
//       the same editState step, together with `seq` (live.seq).
//   live.preview(cmd) -> Promise<{ ok, ids, removed, elements (display elements), plan (prims), message? }>   a ghost: nothing committed
//   live.sync(edits, { seq }) -> Promise<{ mode: 'same'|'append'|'rewind', replayed, skipped, changed }>   after AlmostCAD's undo / redo /
//       reopen: apply the new steps or replay from the nearest checkpoint (every 200 steps); the design's log is the truth
//   live.readAgain(building) -> Promise<{ replayed, skipped: [{ index, label, message }] }>   Read Again: `building` is a fresh read of the file; it
//       becomes the base, the log is replayed on it (the file's own ids are stable: importElementId of a guid), drawn elements come back with
//       the log, edits that no longer fit are skipped and listed (the log keeps them, aligned with the design). The caller makes ONE undo step.
//   live.bake() -> Promise<building>   the head as a new base (the log folded in, cleared; the caller stores it as the model asset)
//   live.building() -> the building view (read.js's shape: levels, elements, info, order) the props / rooms / takeoff code reads
//   live.newId() / live.newPrefix() -> 'ac-<n>'    ids for what a command creates (the id counter is live.seq)
//   live.subscribe(fn) -> unsubscribe   fn({ prev, next, changed: Set, removed: Set, full, rebased }) after every change of the head (the display's feed)
//   live.ensureTypes() -> Promise<result>   the starter types a building lacks, as one logged step
//   live.warm(levelId) -> ms    builds the engine's room-boundary index for a level now (a room hover after an edit is then instant)
//   openingRedraw(head, id, changes) / typeChange(head, ids, typeId) -> a 'steps' command   what has no direct engine write
//   newBuilding({ name, levels = DEFAULT_LEVELS, engine? }) -> Promise<building>   an empty building with levels
//   DEFAULT_LEVELS: Level 1 at 0'-0" and Level 2 at 10'-0" (B2 passes this)
//
// One undo only: AlmostCAD's. The engine's own undo is never used. The clock is fixed so a replay gives the same records.
import { loadEngine } from './engine.js';
import { scrub, MM_PER_IN } from './read.js';
import { typeCommands, sizeOfType, starterTypes } from './types.js';
import { displayKind, levelIdOf, infoOf, fireOf, meshOf, neighboursOf } from './drawn.js';

export const DEFAULT_LEVELS = Object.freeze([Object.freeze({ name: 'Level 1', elevationMm: 0 }), Object.freeze({ name: 'Level 2', elevationMm: 3048 })]);
export const CHECKPOINT_EVERY = 200;
export const BAKE_AT = 1500;   // a replay of 2,000 took 0.85-1.25 s (the engine checks the whole model after each command), so a log is baked before it gets there
const ACTOR = { id: 'almostcad', name: 'AlmostCAD', kind: 'human' };
const STAMP = () => '2026-01-01T00:00:00.000Z';
const KIND_WORD = { wall: ['wall', 'walls'], door: ['door', 'doors'], window: ['window', 'windows'], floor: ['floor', 'floors'], ceiling: ['ceiling', 'ceilings'], roof: ['roof', 'roofs'], stair: ['stair', 'stairs'], room: ['room', 'rooms'], grid: ['grid line', 'grid lines'], column: ['column', 'columns'], beam: ['beam', 'beams'], level: ['level', 'levels'], type: ['type', 'types'] };
const word = (k, n) => `${n} ${(KIND_WORD[k] || [k, `${k}s`])[n === 1 ? 0 : 1]}`;
const kindOfAny = (rec) => (rec.kind === 'level' ? 'level' : rec.kind === 'element_type' ? 'type' : displayKind(rec) || rec.kind);

/** The first words of a zod refusal, plain. */
function schemaWords(cmd, err) {
  const i = err?.issues?.[0];
  if (i && (i.code === 'invalid_union' || /^Invalid discriminator/.test(i.message))) return `The building tools do not know the command "${cmd?.type ?? ''}"`;
  if (!i) return `The building tools do not know the command ${cmd?.type ?? ''}`;
  const where = (i.path || []).filter((x) => typeof x === 'string').join(' ');
  return scrub(`${cmd?.type ? `${String(cmd.type).replace(/_/g, ' ')}: ` : ''}${where ? `${where}: ` : ''}${i.message}`);
}

let keyN = 0;
/** One engine command on a state { head, notes } -> { ok, state, changed, removed, created } | { ok: false, message }. Never throws. */
export function execOn(B, state, cmd) {
  try {
    if (cmd?.type === 'note') {
      const rec = state.head.elements[cmd.id];
      if (!rec) return { ok: false, message: `There is nothing with the id ${cmd.id} to note on` };
      return { ok: true, state: { head: state.head, notes: { ...state.notes, [cmd.id]: { ...state.notes[cmd.id], ...cmd.set } } }, changed: [cmd.id], removed: [], created: [] };
    }
    if (cmd?.type === 'steps') {
      let s = state;
      const changed = new Set(), removed = new Set(), created = new Set();
      for (const c of cmd.commands || []) {
        const r = execOn(B, s, c);
        if (!r.ok) return r;
        s = r.state;
        r.removed.forEach((x) => removed.add(x));
        r.changed.forEach((x) => changed.add(x));
        r.created.forEach((x) => created.add(x));
      }
      const els = s.head.elements;
      return { ok: true, state: s, changed: [...changed].filter((x) => els[x]), removed: [...removed].filter((x) => !els[x]), created: [...created].filter((x) => els[x] && !state.head.elements[x]) };
    }
    const p = B.commandSchema.safeParse(cmd);
    if (!p.success) return { ok: false, message: schemaWords(cmd, p.error) };
    const d = B.withUpgradePolicy(() => true, () => B.planCommit(state.head, [], { idempotencyKey: `ac-run-${++keyN}`, baseRevision: state.head.revision, actor: ACTOR, command: p.data }, STAMP));
    if (!d.ok) return { ok: false, message: scrub(d.error.message), code: d.error.code };
    const cs = d.changeset;
    const created = cs.elements.filter((e) => !cs.before || cs.before[e.id] === null || cs.before[e.id] === undefined).map((e) => e.id);
    return { ok: true, state: { head: d.model, notes: state.notes }, changed: cs.elements.map((e) => e.id), removed: [...(cs.removedIds || [])], created };
  } catch (e) {
    return { ok: false, message: scrub(e?.message || 'the change could not be made') };
  }
}

const sameKey = new WeakMap();
const keyOf = (entry) => { let k = sameKey.get(entry); if (k === undefined) { k = JSON.stringify(entry.cmd); sameKey.set(entry, k); } return k; };
const sameEntry = (a, b) => a === b || keyOf(a) === keyOf(b);

export class Live {
  constructor(B, building) {
    this.B = B;
    this.base = building;
    this.seq = building.seq || 0;
    this.revision = 0;
    this.applied = [];            // [{ entry, touched: [ids], skipped?: message }]
    this.skipped = [];            // what a replay could not apply (sync / createLive)
    this._subs = new Set();
    this._queue = Promise.resolve();
    this._view = null;
    this._infoCache = new WeakMap();
    this._setBase(building);
  }

  _setBase(building) {
    this.base = building;
    const head = { modelId: 'building', revision: 0, elements: building.elements, connections: [], settings: this.B.DEFAULT_SETTINGS };
    this.state = { head, notes: {} };
    this.checkpoints = new Map([[0, this.state]]);
    this.applied = [];
    this._view = null;
    this.revision++;
  }

  get head() { return this.state.head; }
  get log() { return this.applied.map((a) => a.entry); }
  newId() { return `ac-${++this.seq}`; }
  newPrefix() { return `ac-${++this.seq}`; }
  subscribe(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
  _emit(prev, next, changed, removed, full = false, rebased = false) { for (const f of this._subs) { try { f({ prev, next, changed, removed, full, rebased }); } catch (e) { if (globalThis.process?.env?.AC_DEBUG) console.error(e); } } }

  /** A command with what the person's type says it should be drawn at filled in (the engine only knows its own starters' sizes). */
  _prepare(cmd) {
    if (!cmd || !['create_element', 'create_elements', 'create_hosted'].includes(cmd.type) || !cmd.typeId) return cmd;
    const t = this.state.head.elements[cmd.typeId];
    if (t?.kind !== 'element_type') return cmd;
    const s = sizeOfType(t);
    const size = { ...(cmd.size || {}) };
    if (cmd.type === 'create_hosted') {
      if (size.widthMm === undefined && s.widthMm) size.widthMm = s.widthMm;
      if (size.heightMm === undefined && s.heightMm) size.heightMm = s.heightMm;
      const values = { ...(cmd.values || {}) };
      if (s.sillMm !== undefined && values[this.B.OPENING_SILL_KEY] === undefined && cmd.openingType === 'window') values[this.B.OPENING_SILL_KEY] = s.sillMm;
      const op = t.values?.[this.B.DOOR_OPERATION_KEY];
      if (op && values[this.B.DOOR_OPERATION_KEY] === undefined && cmd.openingType === 'door') values[this.B.DOOR_OPERATION_KEY] = op;
      return { ...cmd, size, ...(Object.keys(values).length ? { values } : {}) };
    }
    if (size.thicknessMm === undefined && s.thicknessMm) size.thicknessMm = s.thicknessMm;
    return { ...cmd, size };
  }

  run(cmd, label = '') {
    const r = this._queue.then(() => this._run(cmd, label));
    this._queue = r.catch(() => {});
    return r;
  }

  _run(cmd, label) {
    const c = this._prepare(cmd);
    const prev = this.state;
    const r = execOn(this.B, prev, c);
    if (!r.ok) return { ok: false, message: r.message, ...(r.code ? { code: r.code } : {}) };
    const entry = { label: label || '', cmd: c };
    const touched = [...new Set([...r.changed, ...r.removed])];
    this.state = r.state;
    this.applied.push({ entry, touched });
    if (this.applied.length % CHECKPOINT_EVERY === 0) this.checkpoints.set(this.applied.length, this.state);
    this._view = null;
    this.revision++;
    const changed = new Set(r.changed), removed = new Set(r.removed);
    this._emit(prev.head, this.state.head, changed, removed);
    return { ok: true, entry, ids: r.created, changed: r.changed, removed: r.removed, words: this.describe(prev, r), seq: this.seq, revision: this.revision, needsBake: this.applied.length > BAKE_AT };
  }

  /** "Added 4 walls" / "Deleted wall and its 2 doors": what a change did, in words. */
  describe(prev, r) {
    const kinds = (ids, els) => { const m = new Map(); for (const id of ids) { const rec = els[id]; if (!rec) continue; const k = kindOfAny(rec); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const list = (m) => [...m].map(([k, n]) => word(k, n)).join(', ');
    if (r.removed.length) {
      const m = kinds(r.removed, prev.head.elements);
      const hosted = (m.get('door') || 0) + (m.get('window') || 0);
      const main = [...m].filter(([k]) => k !== 'door' && k !== 'window');
      if (main.length && hosted) return `Deleted ${main.map(([k, n]) => word(k, n)).join(', ')} and its ${[...m].filter(([k]) => k === 'door' || k === 'window').map(([k, n]) => word(k, n)).join(', ')}`;
      return `Deleted ${list(m)}`;
    }
    if (r.created.length) return `Added ${list(kinds(r.created, r.state.head.elements))}`;
    return r.changed.length ? `Changed ${list(kinds(r.changed, r.state.head.elements))}` : 'Nothing changed';
  }

  /** A ghost of a command: what it would make, on a throwaway copy of the state. Nothing is committed and nothing is logged. */
  preview(cmd) {
    return this._queue.then(() => {
      const c = this._prepare(cmd);
      const r = execOn(this.B, this.state, c);
      if (!r.ok) return { ok: false, message: r.message };
      const next = r.state.head;
      const ids = new Set([...r.changed, ...r.created]);
      for (const id of [...ids]) for (const n of neighboursOf(this.B, next.elements, id)) ids.add(n);
      const O = this.base.origin || [0, 0, 0];
      const elements = [];
      const v = this.building();
      for (const id of ids) {
        const rec = next.elements[id];
        if (!rec) continue;
        const info = v.info[id] || infoOf(this.B, next.elements, rec);
        const m = meshOf(this.B, next, rec, info.drawn ? info : { ...info, drawn: true }, O);
        if (m) elements.push(m);
      }
      return { ok: true, ids: r.created, changed: r.changed, removed: r.removed, elements };
    });
  }

  // ───────────── reconcile with the design's log ─────────────
  sync(edits, { seq } = {}) {
    const r = this._queue.then(() => this._sync(edits || [], seq));
    this._queue = r.catch(() => {});
    return r;
  }

  _sync(edits, seq) {
    const A = this.applied;
    let common = 0;
    while (common < A.length && common < edits.length && sameEntry(A[common].entry, edits[common])) common++;
    if (typeof seq === 'number') this.seq = seq;
    if (common === A.length && edits.length === A.length) return { mode: 'same', replayed: 0, skipped: [], changed: [] };
    const prev = this.state;
    const changed = new Set(), removed = new Set();
    let mode = 'append', from = common;
    if (common < A.length) {   // undone, or another history: back to the nearest checkpoint at or before `common`
      mode = 'rewind';
      for (let i = common; i < A.length; i++) A[i].touched.forEach((x) => changed.add(x));
      let cp = 0;
      for (const k of this.checkpoints.keys()) if (k <= common && k > cp) cp = k;
      for (const k of [...this.checkpoints.keys()]) if (k > cp) this.checkpoints.delete(k);
      for (let i = cp; i < common; i++) A[i].touched.forEach((x) => changed.add(x));
      this.state = this.checkpoints.get(cp);
      A.length = cp;
      from = cp;
    }
    const skipped = [];
    for (let i = from; i < edits.length; i++) {
      const e = edits[i];
      const r = execOn(this.B, this.state, e.cmd);
      if (!r.ok) { A.push({ entry: e, touched: [], skipped: r.message }); skipped.push({ index: i, label: e.label || '', message: r.message }); }
      else {
        this.state = r.state;
        const touched = [...new Set([...r.changed, ...r.removed])];
        A.push({ entry: e, touched });
        touched.forEach((x) => changed.add(x));
        r.removed.forEach((x) => removed.add(x));
      }
      if (A.length % CHECKPOINT_EVERY === 0) this.checkpoints.set(A.length, this.state);
    }
    this._view = null;
    this.revision++;
    this.skipped = skipped;
    const full = mode === 'rewind' && changed.size > 2000;
    this._emit(prev.head, this.state.head, changed, removed, full);
    return { mode, replayed: edits.length - from, skipped, changed: [...changed] };
  }

  /** The head as a new base; the log is folded in and cleared. The caller stores the returned building as the model asset. */
  bake() {
    const r = this._queue.then(() => {
      const v = this.building();
      const els = JSON.parse(JSON.stringify(this.state.head.elements));
      for (const [id, n] of Object.entries(this.state.notes)) if (els[id]) Object.assign(els[id], n);
      const b = { ...this.base, elements: els, info: JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(v.info).filter(([id]) => els[id])))), order: v.order.filter((id) => els[id]), levels: v.levels, seq: this.seq, report: { ...this.base.report, ...reportOf(v) } };
      for (const id of Object.keys(b.info)) delete b.info[id].drawn;
      this._setBase(b);
      this._emit(null, this.state.head, new Set(), new Set(), true, true);
      return b;
    });
    this._queue = r.catch(() => {});
    return r;
  }

  /** Read Again with edits: `building` is a fresh read of the file (read.js's answer). It becomes the base, the log is replayed on it
   *  (ids are the file's own: importElementId of the same guid is the same id), drawn elements come back with the log, and the edits that
   *  no longer fit (their wall left the file, say) are skipped and listed. One call, so the caller makes one undo step of it.
   *  -> { replayed, skipped: [{ index, label, message }] } */
  readAgain(building) {
    const r = this._queue.then(() => {
      const edits = this.applied.map((a) => a.entry);
      const prev = this.state;
      this.seq = Math.max(this.seq, building.seq || 0);
      const seq = this.seq;
      this._setBase({ ...building, seq });
      this.seq = seq;
      this.skipped = [];
      const skipped = [];
      for (let i = 0; i < edits.length; i++) {
        const e = edits[i];
        const x = execOn(this.B, this.state, e.cmd);
        if (!x.ok) { this.applied.push({ entry: e, touched: [], skipped: x.message }); skipped.push({ index: i, label: e.label || '', message: x.message }); continue; }
        this.state = x.state;
        this.applied.push({ entry: e, touched: [...new Set([...x.changed, ...x.removed])] });
        if (this.applied.length % CHECKPOINT_EVERY === 0) this.checkpoints.set(this.applied.length, this.state);
      }
      this.skipped = skipped;
      this._emit(prev.head, this.state.head, new Set(), new Set(), true, true);
      return { replayed: edits.length - skipped.length, skipped };
    });
    this._queue = r.catch(() => {});
    return r;
  }

  ensureTypes() {
    const have = new Set(Object.values(this.state.head.elements).filter((e) => e.kind === 'element_type').map((e) => e.id));
    const commands = typeCommands(this.B, have);
    if (!commands.length) return Promise.resolve({ ok: true, ids: [], changed: [], removed: [], words: 'The starter types are in', seq: this.seq, revision: this.revision });
    return this.run({ type: 'steps', commands }, 'Add starter types');
  }

  warm(levelId) {
    const t = performance.now();
    try { this.B.roomAt(this.state.head.elements, levelId, { x: 0, y: 0 }); } catch { /* a warm-up never fails a caller */ }
    return performance.now() - t;
  }

  // ───────────── the view the readers use ─────────────
  /** Levels, elements, info and order in read.js's shape, with what was drawn merged in (cached per revision). */
  building() {
    if (this._view) return this._view;
    const B = this.B, els = this.state.head.elements, base = this.base, notes = this.state.notes;
    const levels = Object.values(els).filter((r) => r.kind === 'level').map((r) => { const old = base.levels?.find((l) => l.id === r.id); return { id: r.id, name: r.name, elevationMm: old && Math.abs(old.elevationMm - r.elevationMm) <= 1 ? old.elevationMm : r.elevationMm }; }).sort((a, b) => a.elevationMm - b.elevationMm);
    const nextOf = (id) => levels[levels.findIndex((l) => l.id === id) + 1] || null;
    const elements = {}, info = {}, order = [];
    const inBase = new Set(base.order);
    const spaceView = (rec) => ({ id: rec.id, kind: 'room', number: notes[rec.id]?.number ?? rec.number, name: notes[rec.id]?.name ?? rec.name, outline: rec.bounds?.outline || [], areaSqM: spaceArea(rec.bounds?.outline), levelId: rec.levelId, drawn: true, spaceId: rec.id });
    for (const id of base.order) {
      const rec = els[id];
      let n = base.info[id];
      if (!rec) { if (n && !n.real) { info[id] = n; order.push(id); } continue; }
      if (rec.kind === 'room' && notes[id]) { elements[id] = { ...rec, ...notes[id] }; n = { ...n, number: notes[id].number ?? n.number, roomName: notes[id].name ?? n.roomName, mark: notes[id].number ?? n.mark }; }
      else elements[id] = rec;
      if (rec.version > 0 && n.real) n = this._edited(n, rec);
      info[id] = n; order.push(id);
    }
    for (const rec of Object.values(els)) {
      if (rec.kind === 'level' || rec.kind === 'element_type' || inBase.has(rec.id)) { if (rec.kind === 'level' || rec.kind === 'element_type') elements[rec.id] = rec; continue; }
      const k = displayKind(rec);
      if (!k) { elements[rec.id] = rec; continue; }
      let n = this._infoCache.get(rec);
      if (!n) { n = infoOf(B, els, rec); this._infoCache.set(rec, n); }
      if (rec.kind === 'space') { elements[rec.id] = spaceView(rec); n = { ...n, number: elements[rec.id].number, roomName: elements[rec.id].name, mark: elements[rec.id].number, name: elements[rec.id].name || 'Room' }; }
      else elements[rec.id] = rec;
      info[rec.id] = n; order.push(rec.id);
    }
    // each room's ceiling: a ceiling over it, else (a drawn room) its own height, else the level's height, marked assumed
    for (const id of order) {
      const n = info[id];
      if (n.kind !== 'room') continue;
      const rec = elements[id];
      const lv = levels.find((l) => l.id === n.level);
      if (!lv || !rec.outline?.length) continue;
      const hit = B.ceilingHeightAt(els, lv.id, interior(rec.outline));
      const own = rec.spaceId ? els[id].ceilingHeightMm : null;
      if (hit) info[id] = { ...n, ceilingMm: hit.heightMm, ceilingFrom: 'ceiling', ceilingNote: 'the ceiling over it', ceilingId: hit.ceilingId };
      else if (n.drawn && own > 0) info[id] = { ...n, ceilingMm: own, ceilingFrom: 'room-height', ceilingNote: "the room's own height" };
      else if (n.drawn || n.ceilingFrom === 'ceiling') {
        const nx = nextOf(lv.id);
        info[id] = nx ? { ...n, ceilingMm: nx.elevationMm - lv.elevationMm, ceilingFrom: 'next-level', ceilingNote: `assumed: ${lv.name} to ${nx.name}` } : { ...n, ceilingMm: null, ceilingFrom: 'none', ceilingNote: 'no ceiling height is known for this room' };
        delete info[id].ceilingId;
      }
    }
    this._view = { ...base, levels, elements, info, order, seq: this.seq };
    return this._view;
  }

  /** The side-table entry of an opened element that has been edited: what the record now says wins over what the file said. */
  _edited(n, rec) {
    const B = this.B, els = this.state.head.elements;
    const out = { ...n };
    if (rec.kind === 'opening') { out.mark = rec.mark; const s = rec.values?.[B.OPENING_SILL_KEY]; if (typeof s === 'number') out.sillMm = s; }
    if (rec.typeId && els[rec.typeId]?.name) out.type = els[rec.typeId].name;
    if (rec.kind === 'wall' || rec.kind === 'opening') { const f = fireOf(B, els, rec); if (f) out.fire = f; }
    return out;
  }

  /** The value an element has for an engine key: its own, else its type's (a wall's fire resistance, a door's operation). */
  valueOf(id, key) {
    const els = this.state.head.elements, rec = els[id];
    const own = rec?.values?.[key];
    if (own !== undefined && own !== null && own !== '') return own;
    return rec?.typeId ? els[rec.typeId]?.values?.[key] : undefined;
  }

  levelOf(id) {
    const n = this.building().info[id];
    return n?.level ?? levelIdOf(this.state.head.elements[id], this.state.head.elements);
  }
}

const spaceArea = (o) => { let s = 0; for (let i = 0; i < (o?.length || 0); i++) { const p = o[i], q = o[(i + 1) % o.length]; s += p.x * q.y - q.x * p.y; } return Math.round((Math.abs(s / 2) / 1e6) * 100) / 100; };
function interior(outline) {
  let x = 0, y = 0;
  for (const p of outline) { x += p.x; y += p.y; }
  const c = { x: x / outline.length, y: y / outline.length };
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) { const a = outline[i], b = outline[j]; if ((a.y > c.y) !== (b.y > c.y) && c.x < ((b.x - a.x) * (c.y - a.y)) / (b.y - a.y) + a.x) inside = !inside; }
  if (inside) return c;
  const a = outline[0], b = outline[1];   // a concave outline: a point just inside its first edge
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  return { x: (a.x + b.x) / 2 - (dy / L) * 50, y: (a.y + b.y) / 2 + (dx / L) * 50 };
}

/** The report's counts of a building view (Counts says them). */
export function reportOf(v) {
  const counts = new Map();
  for (const id of v.order) { const n = v.info[id]; const k = `${n.kind}|${n.real ? 'real' : 'shape'}`; counts.set(k, (counts.get(k) || 0) + 1); }
  const kinds = [];
  for (const [label, key] of [['Walls', 'wall'], ['Doors', 'door'], ['Windows', 'window'], ['Floors', 'floor'], ['Ceilings', 'ceiling'], ['Roofs', 'roof'], ['Stairs', 'stair'], ['Columns', 'column'], ['Beams', 'beam'], ['Rooms', 'room'], ['Grids', 'grid']]) {
    const real = counts.get(`${key}|real`) || 0, shape = counts.get(`${key}|shape`) || 0;
    if (real + shape) kinds.push({ kind: key, label, real, shape, total: real + shape });
  }
  const real = kinds.reduce((s, k) => s + k.real, 0), shape = kinds.reduce((s, k) => s + k.shape, 0);
  return { kinds, summary: real + shape === 0 ? 'An empty building.' : `${real} ${real === 1 ? 'element' : 'elements'} built as real walls, doors, floors and rooms${shape ? `; ${shape} other ${shape === 1 ? 'element' : 'elements'} shown as shapes` : ''}.` };
}

/** An empty building with levels (and the starter types): the base a New Building makes. */
export async function newBuilding({ name = 'Building', levels = DEFAULT_LEVELS, engine = null, root } = {}) {
  const B = engine || await loadEngine({ base: root });
  let state = { head: { modelId: 'building', revision: 0, elements: {}, connections: [], settings: B.DEFAULT_SETTINGS }, notes: {} };
  let seq = 0;
  const ids = [];
  const cmds = [...levels].sort((a, b) => a.elevationMm - b.elevationMm).map((l) => ({ type: 'create_level', levelId: `ac-${++seq}`, name: l.name, elevationMm: l.elevationMm }));
  cmds.push(...typeCommands(B));
  for (const c of cmds) {
    const r = execOn(B, state, c);
    if (!r.ok) throw new Error(r.message);
    state = r.state;
    if (c.type === 'create_level') ids.push(c.levelId);
  }
  const els = JSON.parse(JSON.stringify(state.head.elements));
  const lv = ids.map((id) => ({ id, name: els[id].name, elevationMm: els[id].elevationMm }));
  const b = { v: 1, name, file: '', schema: 'drawn', unit: 'mm', sourceKey: 'ac', origin: [0, 0, 0], levels: lv, elements: els, info: {}, order: [], seq, report: { kinds: [], notes: [], summary: 'An empty building.', shapeBoxes: 0, readMs: 0 } };
  return b;
}

export async function createLive({ building, edits = [], seq, engine = null, root } = {}) {
  const B = engine || await loadEngine({ base: root });
  const live = new Live(B, building || await newBuilding({ engine: B }));
  if (typeof seq === 'number') live.seq = Math.max(live.seq, seq);
  if (edits.length) { await live.sync(edits, { seq: live.seq }); }
  return live;
}

// ───────────── commands that have no direct engine write ─────────────
/** A door or window changed in what the engine has no write for (Mark, Width, Height, Sill, Swing, Flip): deleted and drawn again under the
 *  same id, in one step. changes: { mark?, widthMm?, heightMm?, sillMm?, flip?, operation?, typeId? } */
export function openingRedraw(B, head, id, changes = {}) {
  const el = head.elements[id];
  if (el?.kind !== 'opening') return null;
  const side = el.values?.['host.side'] === -1 ? -1 : 1;
  const values = { ...(el.values || {}) };
  delete values['host.side'];
  if (changes.sillMm !== undefined) values[B.OPENING_SILL_KEY] = changes.sillMm;
  if (changes.operation !== undefined) values[B.DOOR_OPERATION_KEY] = changes.operation;
  const typeId = changes.typeId !== undefined ? changes.typeId : el.typeId;
  return {
    type: 'steps',
    commands: [
      { type: 'delete_elements', ids: [id], policy: 'refuse' },
      { type: 'create_hosted', elementId: id, kind: 'opening', hostId: el.hostId, openingType: el.openingType, s: el.offset, side: changes.flip ? -side : side,
        ...(typeId ? { typeId } : {}), mark: changes.mark !== undefined ? changes.mark : el.mark, size: { widthMm: changes.widthMm ?? el.width, heightMm: changes.heightMm ?? el.height }, ...(Object.keys(values).length ? { values } : {}) },
    ],
  };
}

/** A wall's, floor's or ceiling's type changed: the engine's set_element_type, and for a wall or floor the thickness the type says. */
export function typeChange(head, ids, typeId) {
  const t = typeId ? head.elements[typeId] : null;
  const commands = [{ type: 'set_element_type', elementIds: ids, typeId: typeId || null }];
  const th = t ? sizeOfType(t).thicknessMm : undefined;
  const thick = ids.filter((id) => { const k = head.elements[id]?.kind; return k === 'wall' || k === 'slab'; });
  if (th && thick.length) commands.push({ type: 'set_element_thickness', elementIds: thick, thicknessMm: th });
  return { type: 'steps', commands };
}

export { starterTypes, MM_PER_IN };
