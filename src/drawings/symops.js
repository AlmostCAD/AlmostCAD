// (0.113.0 c115d) The shop symbols' records from what a person or an AI asked for, checked: one place both the commands
// (shopcmds.js) and the AI-control tools (automation) make them, so they make the same records. DOM-free. A record that
// cannot be made throws an Error whose words say what to fix.
import { SYMBOLS } from './shopsyms.js';
import { normTol, parseFit, fitDeviation, fitProblem } from './tolerance.js';

const CHAR_IDS = new Set(SYMBOLS.characteristics.map((c) => c.id));
const MOD_IDS = new Set(SYMBOLS.modifiers.map((m) => m.id));
const WELD_IDS = new Set(SYMBOLS.welds.map((w) => w.id));
const str = (v, n = 40) => (v === undefined || v === null ? '' : String(v).trim().slice(0, n));
const fail = (m) => { const e = new Error(m); e.inputError = true; throw e; };

/** A datum reference: { l: 'A', m: '' | 'M' | 'L' | 'S' } or null for an empty one. */
function datumRef(d, k) {
  if (!d) return null;
  const l = str(typeof d === 'string' ? d : d.l ?? d.letter, 3).toUpperCase();
  if (!l) return null;
  if (!/^[A-Z]{1,2}(-[A-Z]{1,2})?$/.test(l)) fail(`Datum ${k + 1}: a letter (A, B, C ...) or two joined (A-B), not "${l}"`);
  const m = str(typeof d === 'string' ? '' : d.m ?? d.modifier, 2).toUpperCase();
  if (m && !['M', 'L', 'S'].includes(m)) fail(`Datum ${l}'s modifier: M, L or S (or none)`);
  return { l, ...(m ? { m } : {}) };
}

function fcfRow(o, what) {
  const tol = str(o.tol ?? o.tolerance, 16);
  if (!tol) fail(`${what}: give the tolerance (such as .010)`);
  const mods = (Array.isArray(o.mods ?? o.modifiers) ? (o.mods ?? o.modifiers) : []).map((m) => str(m, 3).toUpperCase()).filter(Boolean);
  for (const m of mods) if (!MOD_IDS.has(m)) fail(`${what}: modifier ${m} is not one of ${[...MOD_IDS].join(', ')}`);
  const datums = (Array.isArray(o.datums) ? o.datums : []).slice(0, 3).map(datumRef).filter(Boolean);
  if ((o.datums || []).length > 3) fail(`${what}: up to three datum references`);
  return { tol, ...(o.dia || o.diameter ? { dia: true } : {}), ...(o.sphere ? { sphere: true } : {}), ...(mods.length ? { mods } : {}), ...(str(o.proj ?? o.projected) ? { proj: str(o.proj ?? o.projected, 12) } : {}), datums };
}

/** A feature control frame's own fields. */
export function fcfFields(o) {
  const char = str(o.char ?? o.characteristic, 20).toLowerCase().replace(/[^a-z]/g, '');
  if (!CHAR_IDS.has(char)) fail(`Characteristic: one of ${[...CHAR_IDS].join(', ')}`);
  const row = fcfRow(o, 'The frame');
  const def = SYMBOLS.characteristics.find((c) => c.id === char);
  if (!def.datums && row.datums.length) fail(`${def.label} is a form tolerance: it takes no datum references`);
  const comp = o.composite && (o.composite.tol ?? o.composite.tolerance) ? fcfRow(o.composite, 'The lower row') : null;
  return { char, ...row, ...(comp ? { composite: comp } : {}) };
}

export function datumFields(o) {
  const letter = str(o.letter, 3).toUpperCase();
  if (!/^[A-Z]{1,2}$/.test(letter) || /[IOQ]/.test(letter)) fail('Datum letter: A to Z (not I, O or Q), or two letters');
  return { letter };
}

export function surfaceFields(o) {
  const type = ['basic', 'removal', 'noremoval'].includes(o.type) ? o.type : o.type ? fail('Surface: basic, removal (material removal required) or noremoval (prohibited)') : 'removal';
  const lay = SYMBOLS.lays.some((l) => l.id === (o.lay ?? '')) ? (o.lay ?? '') : fail(`Lay: one of ${SYMBOLS.lays.map((l) => l.id || '(none)').join(', ')}`);
  return { type, ra: str(o.ra ?? o.roughness, 10), raMin: str(o.raMin ?? o.roughness_min, 10), method: str(o.method ?? o.production, 30), lay, allowance: str(o.allowance, 10), ...(o.allAround ?? o.all_around ? { allAround: true } : {}), leader: o.leader !== false };
}

export function edgeFields(o) {
  const type = ['+', '-', '±'].includes(o.type) ? o.type : o.type ? fail('Edge: + (passing), - (undercut) or ± (either)') : '-';
  if (type === '±' && !str(o.size)) fail('Edge ±: give the size it may pass or undercut');
  return { type, size: str(o.size, 10), size2: str(o.size2, 10) };
}

function weldSide(o, what) {
  if (!o || !o.type || o.type === 'none') return null;
  if (!WELD_IDS.has(o.type)) fail(`${what}: a weld of ${[...WELD_IDS].filter((x) => x !== 'none').join(', ')}`);
  const out = { type: o.type };
  for (const k of ['size', 'throat', 'length', 'pitch', 'angle', 'root', 'count']) { const v = str(o[k], 16); if (v) out[k] = v; }
  if (o.pitch && !o.length) fail(`${what}: a pitch goes with a length (length-pitch, such as 2-6)`);
  const c = o.contour ?? '';
  if (c && !['flush', 'convex', 'concave'].includes(c)) fail(`${what}: contour flush, convex or concave`);
  if (c) out.contour = c;
  const fi = str(o.finish, 1).toUpperCase();
  if (fi && !['C', 'G', 'H', 'M', 'R', 'U'].includes(fi)) fail(`${what}: finish C, G, H, M, R or U`);
  if (fi && !c) fail(`${what}: a finish goes with a contour`);
  if (fi) out.finish = fi;
  if (o.centered && (o.type === 'spot' || o.type === 'seam')) out.centered = true;
  return out;
}

export function weldFields(o) {
  const arrow = weldSide(o.arrow, 'Arrow side');
  const other = weldSide(o.other, 'Other side');
  if (!arrow && !other) fail('Pick a weld for the arrow side or the other side');
  if (arrow?.centered || other?.centered) { if (arrow && other) fail('A spot or seam weld with no side goes alone on the line'); }
  return {
    ...(arrow ? { arrow } : {}), ...(other ? { other } : {}),
    ...(o.allAround ?? o.all_around ? { allAround: true } : {}), ...(o.field ? { field: true } : {}),
    ...(str(o.tail, 60) ? { tail: str(o.tail, 60) } : {}), ...(o.tailBox ?? o.tail_box ? { tailBox: true } : {}),
    ...(o.stagger && arrow && other ? { stagger: true } : {}), dir: o.dir === 'left' ? 'left' : 'right',
  };
}

export function holeNoteFields(o) {
  const places = [1, 2, 3, 4].includes(o.places) ? o.places : 3;
  return { places, count: o.count === 'all' ? 'all' : 'one', ...(o.oneLine ?? o.one_line ? { oneLine: true } : {}) };
}

export function chamferFields(o) {
  return { form: o.form === 'dxd' ? 'dxd' : 'dxa', fmt: o.fmt === 'dec' ? 'dec' : 'frac', places: [1, 2, 3, 4].includes(o.places) ? o.places : 3 };
}

export const FIELDS_OF = { fcf: fcfFields, datum: datumFields, surface: surfaceFields, edge: edgeFields, weld: weldFields, holenote: holeNoteFields, chamfer: chamferFields };
/** Every field a kind keeps (an edit replaces them all). */
export const OWN_KEYS = {
  fcf: ['char', 'tol', 'dia', 'sphere', 'mods', 'proj', 'datums', 'composite'],
  datum: ['letter'],
  surface: ['type', 'ra', 'raMin', 'method', 'lay', 'allowance', 'allAround', 'leader'],
  edge: ['type', 'size', 'size2'],
  weld: ['arrow', 'other', 'allAround', 'field', 'tail', 'tailBox', 'stagger', 'dir'],
  holenote: ['places', 'count', 'oneLine'],
  chamfer: ['form', 'fmt', 'places'],
};

/** The other names a symbol's fields are given by when it is added (the add's words), as the record keeps them. */
export const FIELD_ALIASES = {
  tolerance: 'tol', modifiers: 'mods', projected: 'proj', diameter: 'dia', characteristic: 'char', roughness: 'ra', roughness_min: 'raMin',
  production: 'method', all_around: 'allAround', tail_box: 'tailBox', one_line: 'oneLine',
};

/**
 * 0.115.0 fix: an edit of a symbol's fields by the names its add takes (tolerance as well as tol ...). Unknown fields
 * are refused in words; -> { rec: the record as it would be, changed: false when the edit changes nothing }.
 */
export function editSymFields(rec, fields = {}) {
  const own = OWN_KEYS[rec.kind];
  if (!own) fail(`A ${rec.kind} has no fields to edit`);
  const extra = rec.kind === 'fcf' ? ['composite'] : [];
  const given = {};
  for (const [k, v] of Object.entries(fields || {})) {
    const key = Object.hasOwn(FIELD_ALIASES, k) && own.includes(FIELD_ALIASES[k]) ? FIELD_ALIASES[k] : k;
    if (!own.includes(key) && !extra.includes(key)) {
      const names = own.flatMap((x) => [x, ...Object.keys(FIELD_ALIASES).filter((a) => FIELD_ALIASES[a] === x)]);
      fail(`fields: "${k}" is not a field of this ${rec.kind === 'fcf' ? 'feature control frame' : rec.kind === 'holenote' ? 'hole note' : `${rec.kind} symbol`} (its fields: ${names.join(', ')})`);
    }
    given[key] = v;
  }
  const next = JSON.parse(JSON.stringify(rec));
  setSymFields(next, { ...Object.fromEntries(own.filter((k) => rec[k] !== undefined).map((k) => [k, rec[k]])), ...given });
  const pick = (r) => JSON.stringify(own.map((k) => [k, r[k] ?? null]));
  return { rec: next, changed: pick(next) !== pick(rec) };
}

/** A symbol record's fields replaced with checked new ones (the record's place and attachments kept). */
export function setSymFields(rec, input) {
  const f = FIELDS_OF[rec.kind](input);
  for (const k of OWN_KEYS[rec.kind]) delete rec[k];
  Object.assign(rec, f);
  return rec;
}

/**
 * A tolerance from what was asked: { kind, upper, lower, places, fit, show, member } (fits checked at `size` inches
 * when given). null for none.
 */
export function tolFields(o, size = null) {
  if (!o || o.kind === 'none' || o === 'none') return o?.kind === 'none' || o === 'none' ? { kind: 'none' } : null;
  const kinds = ['symmetric', 'deviation', 'limits', 'basic', 'reference', 'fit'];
  if (!kinds.includes(o.kind)) fail(`Tolerance: none, ${kinds.join(', ')}`);
  const t = { kind: o.kind, places: o.places ?? 3 };
  const num = (v, what) => { const n = Number(v); if (!Number.isFinite(n)) fail(`${what}: a number of inches (such as .005)`); return n; };
  if (o.kind === 'symmetric') t.upper = Math.abs(num(o.upper ?? o.value, 'Tolerance'));
  if (o.kind === 'deviation' || o.kind === 'limits') {
    t.upper = num(o.upper, 'Upper');
    t.lower = num(o.lower, 'Lower');
    if (t.upper < t.lower) fail('Upper is below Lower: swap them');
  }
  if (o.kind === 'fit') {
    const f = String(o.fit ?? '').trim();
    if (!parseFit(f)) fail(`Fit: a hole and shaft class (H7/g6), one of them (H7, g6) or an inch class (RC5), not "${f}"`);
    { const p = fitProblem(f); if (p) fail(`Fit: ${p}`); }
    t.fit = f;
    t.fitShow = ['class', 'dev', 'limits'].includes(o.show ?? o.fitShow) ? (o.show ?? o.fitShow) : 'class';
    t.member = o.member === 'shaft' ? 'shaft' : 'hole';
    if (size != null) { const d = fitDeviation(size, f, t.member); if (d.error) fail(d.error); }
  }
  return normTol(t);
}

/**
 * 0.115.0 fix: a datum letter already standing on the sheet (a letter names one datum feature): the words of the
 * warning, or null. dims: the sheet's dims; except: the record being edited.
 */
export function datumClash(dims, letter, except = null) {
  const l = String(letter || '').toUpperCase();
  if (!l) return null;
  const other = (dims || []).find((x) => x.kind === 'datum' && x.id !== except && String(x.letter || '').toUpperCase() === l);
  return other ? `Datum ${l} is on this sheet already: a datum letter names one feature (give this one another letter, or delete the other)` : null;
}
