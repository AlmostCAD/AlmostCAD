// The takeoff's fabrication choices (pure, Node-tested; round 7 - the takeoff's dialogs match the DUCT tab
// and need more options): what DESIGN's DUCT dialogs ask of a fitting - the connector on each opening (a tee's
// branch too) and a flange's depth, the seam, the slip / drive side, how straight duct and a transition are made,
// turning vanes, the material and its gauge - set in TAKEOFF for a whole duct line or for one fitting, and sent with
// its AlmostCAM items. Nothing set: AlmostCAM's own standards decide, as they always have.
//
//   FAB_FIELDS                        the choices, in the order DESIGN's dialog asks them (its words for the dialog,
//                                     the panel's sentence case beside them)
//   fabOf(v) / fabOut(f)              read (checked against the shop's lists) / write a set of choices
//   lineFab(job, id), pieceFab(job, ref), fabFor(job, ref)   a line's, a piece's own, and the two together
//   fabTargets(job, ref)              which choices a piece takes (vanes only on an elbow, the branch only on a tee, a
//                                     flange's depth only on a flanged side, the drive side only rectangular...)
//   setFab(job, refs, key, value)     an edit: set (or clear, with null or '') one choice on lines or pieces
//   fabItem(f, { shape, kind })       the AlmostCAM item fields of a set of choices (a tee's branch: `_fp`, its
//                                     fit_params' - the job puts them there)
//
// Where they live: a line's on the run (`fab`); an elbow's, a transition's or an offset's on its vertex's settings
// (`fit[k].fab`); a cap's, an end fitting's, a tap's or a tee's on the run's end (`start.fab` / `end.fab`); an
// accessory's on itself (`acc[i].fab`). A straight takes its line's.
import { CONNECTORS, SEAMS, DRIVE_ON, MATERIALS, CONSTRUCTIONS, TRANSITION_PIECES, gaugeTable, DUCT_STANDARDS } from '../duct/catalog.js';

/**
 * The choices, in the order DESIGN's DUCT dialog asks them (its words for the dialog, the panel's sentence case):
 * tee - only a tee's; of - a flange's depth, only when that side is flanged; straight - straight duct's (its line's);
 * transition - a transition's or an offset's; elbow - only an elbow's; rect - only on rectangular duct.
 */
export const FAB_FIELDS = [
  { key: 'endA', label: 'Side A', panel: 'Side A', list: 'conn' },
  { key: 'endB', label: 'Side B', panel: 'Side B', list: 'conn' },
  { key: 'endC', label: 'Branch', panel: 'Branch', list: 'conn', tee: true },
  { key: 'flangeA', label: 'Side A Flange Depth', panel: 'Side A flange depth', length: true, of: 'endA' },
  { key: 'flangeB', label: 'Side B Flange Depth', panel: 'Side B flange depth', length: true, of: 'endB' },
  { key: 'seam', label: 'Seam', panel: 'Seam', list: 'seam' },
  { key: 'driveOn', label: 'Drive On', panel: 'Drive on', list: 'drive', rect: true },
  { key: 'construction', label: 'Construction', panel: 'Construction', list: 'construction', rect: true, straight: true },
  { key: 'pieces', label: 'Pieces', panel: 'Pieces', list: 'pieces', rect: true, transition: true },
  { key: 'vanes', label: 'Turning Vanes (bought)', panel: 'Turning vanes', count: true, elbow: true, rect: true },
  { key: 'material', label: 'Material', panel: 'Material', list: 'material' },
  { key: 'gauge', label: 'Gauge', panel: 'Gauge', list: 'gauge' },
];
/** The connectors a flange's depth is asked for. */
export const FLANGED = new Set(['flange_out', 'flange_in']);
const MAX_FLANGE = 6;
const KEYS = new Set(FAB_FIELDS.map((f) => f.key));
const MAX_VANES = 60;

/** The shop's choices for one field: [{ key, label }] (a gauge's by the material: galvanized when none is picked). */
export function fabChoices(field, { material = null } = {}) {
  const f = typeof field === 'string' ? FAB_FIELDS.find((x) => x.key === field) : field;
  if (!f) return [];
  if (f.list === 'conn') return CONNECTORS.map((c) => ({ key: c.key, label: c.label }));
  if (f.list === 'seam') return SEAMS.map((c) => ({ key: c.key, label: c.label }));
  if (f.list === 'drive') return DRIVE_ON.map((c) => ({ key: c.key, label: c.label }));
  if (f.list === 'construction') return CONSTRUCTIONS.map((c) => ({ key: c.key, label: c.label }));
  if (f.list === 'pieces') return TRANSITION_PIECES.map((c) => ({ key: c.key, label: c.label }));
  if (f.list === 'material') return MATERIALS.map((c) => ({ key: c.key, label: c.label }));
  if (f.list === 'gauge') return gaugeTable(material || DUCT_STANDARDS.defaults.material).map(([g, t]) => ({ key: String(g), label: `${g} ga (${t}")` }));
  return [];
}

/** A value that is one of the field's choices (or a vanes count): the value, else undefined. */
function valid(key, v, material) {
  if (v == null || v === '') return undefined;
  if (key === 'vanes') { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= MAX_VANES ? n : undefined; }
  if (key === 'flangeA' || key === 'flangeB') { const x = Math.round(Number(v) * 16) / 16; return Number.isFinite(x) && x > 0 && x <= MAX_FLANGE ? x : undefined; }
  const s = String(v);
  return fabChoices(key, { material }).some((c) => c.key === s) ? s : undefined;
}

/** A set of choices read from a file or a dialog: only known keys with values the shop's lists hold; undefined when none. */
export function fabOf(v) {
  if (!v || typeof v !== 'object') return undefined;
  const out = {};
  for (const key of KEYS) {
    if (key === 'gauge') continue;
    const x = valid(key, v[key], null);
    if (x !== undefined) out[key] = x;
  }
  // a gauge is one of its material's (galvanized's when the set names none)
  const g = valid('gauge', v.gauge, out.material);
  if (g !== undefined) out.gauge = g;
  return Object.keys(out).length ? out : undefined;
}
/** A set of choices as a file keeps it (the same keys; nothing when empty). */
export const fabOut = (f) => (f && Object.keys(f).length ? { ...f } : undefined);

const runOf = (job, id) => job.runs.find((r) => r.id === id) || null;

/**
 * Where a piece's own choices live (created when `make`): the object that holds `fab`, or null when the piece keeps
 * none of its own (a straight, a joint, a whole line: the line's).
 */
function home(job, ref, { make = false } = {}) {
  const r = runOf(job, ref?.run);
  if (!r) return null;
  if (ref.kind === 'elbow' || ref.kind === 'transition' || ref.kind === 'offset') {
    const k = ref.vtx;
    if (!Number.isInteger(k) || k < 1 || k > r.pts.length - 2) return null;
    if (!r.fit?.[k] && !make) return null;
    r.fit ||= {};
    return (r.fit[k] ||= {});
  }
  if (['cap', 'collar', 'riser', 'drop', 'tee', 'end'].includes(ref.kind) && (ref.which === 'start' || ref.which === 'end')) return r[ref.which];
  if (ref.kind === 'accessory') return r.acc?.[ref.acc] || null;
  return null;
}

/** A line's choices ({} when none). */
export const lineFab = (job, id) => ({ ...(runOf(job, id)?.fab || {}) });
/** A piece's own choices ({} when none: it takes its line's). */
export function pieceFab(job, ref) {
  if (!ref?.run || ref.kind === 'line') return {};
  return { ...(home(job, ref)?.fab || {}) };
}
/** What a piece is made with: its line's choices, its own over them. */
export const fabFor = (job, ref) => ({ ...lineFab(job, ref?.run), ...pieceFab(job, ref) });

/** Whether a piece keeps choices of its own (else what it shows and sets are its line's). */
export const ownsFab = (ref) => !!ref?.run && ['elbow', 'transition', 'offset', 'cap', 'collar', 'riser', 'drop', 'tee', 'accessory'].includes(ref.kind);

/** The choices a piece takes: a field list (vanes only on an elbow, the drive side only on a rectangular duct). */
export function fabTargets(job, ref) {
  const r = runOf(job, ref?.run);
  if (!r) return [];
  const seg = ref.kind === 'straight' || ref.kind === 'joint' ? ref.seg ?? 0 : Number.isInteger(ref.vtx) ? Math.max(0, ref.vtx - 1) : ref.which === 'end' ? r.segs.length - 1 : 0;
  const rect = (r.segs[Math.min(seg, r.segs.length - 1)]?.size?.shape || 'rect') === 'rect' || r.segs.some((s) => s.size?.shape === 'rect');
  const k = ref.kind, now = fabFor(job, ref);
  // (a transition's pieces: a rectangular one's, rectangular both sides - a square to round is made its own way)
  const both = Number.isInteger(ref.vtx) ? [r.segs[ref.vtx - 1], r.segs[ref.vtx]].every((x) => (x?.size?.shape || 'rect') === 'rect') : rect;
  return FAB_FIELDS.filter((f) => (!f.elbow || k === 'elbow') && (!f.rect || rect) && (!f.tee || k === 'tee') && (!f.of || FLANGED.has(now[f.of]))
    && (!f.straight || ['line', 'straight', 'joint'].includes(k)) && (!f.transition || k === 'line' || (['transition', 'offset'].includes(k) && both)));
}

/** The duct ends at a tee (a tee's choices are kept on each, as its AlmostCAM type is): [{ r, which }]. */
function teeEnds(job, ref) {
  const r = runOf(job, ref.run);
  const e = r?.[ref.which];
  if (!e || e.k !== 'tee') return [];
  const ids = new Set([r.id, ...(e.with || [])]);
  const out = [];
  for (const id of ids) {
    const o = runOf(job, id);
    if (!o) continue;
    for (const w of ['start', 'end']) if (o[w].k === 'tee' && (o === r ? w === ref.which : [...ids].some((x) => x !== id && (o[w].with || []).includes(x)))) out.push({ r: o, which: w });
  }
  return out;
}

const fail = (why) => ({ ok: false, why, made: [], gone: [] });
const done = (extra = {}) => ({ ok: true, made: [], gone: [], ...extra });

/**
 * Set one choice on lines or pieces (null or '': taken off, the line's - or AlmostCAM's standard - used again). A piece
 * that keeps none of its own (a straight) sets its line's. A gauge has to be one of the material's (the piece's or
 * its line's). -> done | fail
 */
export function setFab(job, refs, key, value) {
  if (!KEYS.has(key)) return fail(`"${key}" is not a fabrication choice`);
  const list = (Array.isArray(refs) ? refs : [refs]).filter(Boolean);
  if (!list.length) return fail('Pick a duct line or a fitting');
  let n = 0;
  // (a tee's are kept on every duct end at it: whichever duct the tee is made with finds them)
  const atTee = (ref) => { const t = teeEnds(job, ref); return t.length ? t.map((x) => ({ ...ref, run: x.r.id, which: x.which })) : [ref]; };
  const all = list.flatMap((ref) => (ref.kind === 'tee' ? atTee(ref) : [ref]));
  for (const ref of all) {
    const r = runOf(job, ref.run);
    if (!r) return fail('That duct is not in the takeoff any more');
    const own = ownsFab(ref);
    const holder = own ? home(job, ref, { make: true }) : r;
    if (!holder) return fail('That piece keeps no fabrication choices');
    if (value == null || value === '') {
      if (holder.fab && key in holder.fab) { delete holder.fab[key]; n++; }
      if (holder.fab && !Object.keys(holder.fab).length) delete holder.fab;
      // (a vertex's settings left empty go too)
      if (own && Number.isInteger(ref.vtx) && r.fit?.[ref.vtx] && !Object.keys(r.fit[ref.vtx]).length) { delete r.fit[ref.vtx]; if (!Object.keys(r.fit).length) delete r.fit; }
      continue;
    }
    const material = key === 'gauge' ? (own ? fabFor(job, ref).material : r.fab?.material) : null;
    const v = valid(key, value, material);
    if (v === undefined) return fail(key === 'gauge' ? `${value} ga is not a gauge of ${material || DUCT_STANDARDS.defaults.material}` : `"${value}" is not one of the choices`);
    holder.fab = { ...(holder.fab || {}), [key]: v };
    // a material whose gauges do not hold the gauge picked before: the gauge goes back to the standard
    if (key === 'material' && holder.fab.gauge && valid('gauge', holder.fab.gauge, v) === undefined) delete holder.fab.gauge;
    n++;
  }
  return done({ n });
}

/**
 * The AlmostCAM item fields of a set of choices for a piece of this shape and kind (what is not set is left to
 * AlmostCAM's standards): a flange's depth only on a flanged side, construction only on rectangular straight duct, a
 * transition's pieces only on a rectangular transition, a tee's branch connector as `_fp` (its fit_params' branch_end:
 * the job puts it there).
 */
export function fabItem(f, { shape = 'rect', kind = null } = {}) {
  if (!f || !Object.keys(f).length) return {};
  const out = {};
  if (f.endA) out.end_a = f.endA;
  if (f.endB) out.end_b = f.endB;
  if (f.flangeA && FLANGED.has(f.endA)) out.end_a_flange = f.flangeA;
  if (f.flangeB && FLANGED.has(f.endB)) out.end_b_flange = f.flangeB;
  if (f.seam) out.seam = f.seam;
  if (f.driveOn && shape === 'rect') out.drive_on = f.driveOn;
  if (f.construction && shape === 'rect' && kind === 'straight') out.construction = f.construction;
  if (f.pieces && shape === 'rect' && kind === 'transition') out.piece_construction = f.pieces;
  if (f.endC && kind === 'tee') out._fp = { branch_end: f.endC };
  if (f.material) {
    out.material = f.material;
    out.gauge_table = (DUCT_STANDARDS.materials[f.material]?.label || 'Galvanized').toUpperCase();
  }
  if (f.gauge) out.gauge = String(f.gauge);
  if (f.vanes > 0) out.special = `Turning vanes: ${f.vanes} (bought)`;
  return out;
}

/**
 * A model piece's choices (geometry.js pieces: an elbow's vtx - a riser's turn up its end's -, a transition's seg is its
 * vertex, an end's which).
 */
export function modelPieceRef(p) {
  if (!p?.run) return null;
  if (p.tapFace) return { run: p.run, kind: 'collar', which: p.which === 'end' ? 'end' : 'start' };
  return p.kind === 'elbow' && (p.riserTurn || p.roofTop) ? { run: p.run, kind: p.dropTurn ? 'drop' : 'riser', which: p.which }
    : p.kind === 'elbow' ? { run: p.run, kind: 'elbow', vtx: p.vtx }
    : p.kind === 'transition' ? { run: p.run, kind: 'transition', vtx: p.seg }
      : p.kind === 'cap' || p.kind === 'tee' ? { run: p.run, kind: p.kind, which: p.which }
        : p.kind === 'collar' && !p.terminal ? { run: p.run, kind: 'collar', which: p.which === 'end' ? 'end' : 'start' }
          : p.kind === 'accessory' ? { run: p.run, kind: 'accessory', acc: p.acc }
            : { run: p.run, kind: 'line' };
}
export function modelPieceFab(job, p) {
  const ref = modelPieceRef(p);
  return ref ? fabFor(job, ref) : {};
}
