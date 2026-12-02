// Thread data for the Thread command and the Tapped / Taper Tapped hole (0.113.0): unified inch (UNC / UNF), metric
// (M profile, coarse and fine) and pipe (NPT). The unified coarse rows the parts library already has
// (inch-fasteners.json unc_threads, read through the same file the hardware uses) are taken as they are;
// data/threads.json adds the rest. Pure: no DOM, no kernel. Every length out of here is in inches.
//
//   THREAD_TYPES                          [{ value, label }]
//   threadSizes(type)                     nominal sizes in order ('#10', '1/4', 'M6', '1/2')
//   threadDesignations(type, size)        designations of a size ('1/4-20 UNC', '1/4-28 UNF'; 'M10x1.5'; '1/2-14 NPT')
//   threadRow(type, designation)          { type, size, designation, d, pitch, tpi, tapDrill, tapDrillDia, minor, ... }
//   threadClasses(type, internal)         the classes ('2A', '6H'); [] for pipe threads
//   defaultClass(type, internal)
//   threadNote(spec)                      '1/4-20 UNC-2B', 'M6x1-6H LH', '1/2-14 NPT'
//   nearestThread(type, dia, internal)    the designation whose major (outside) or tap drill (hole) is nearest dia
//   nptDiameters(row, depth)              a pipe thread's diameters at a depth from its large end
//   threadSpec(o)                         a whole spec checked and filled in from { type, designation, cls, hand }
//   holeDefaults()                        a new Hole's sizes as expressions ('13/32 in' ...), from the data
import FI from './data/inch-fasteners.json' with { type: 'json' };
import TD from './data/threads.json' with { type: 'json' };

const MM = 1 / 25.4;
export const THREAD_TYPES = [
  { value: 'unified', label: 'Unified Inch (UNC / UNF)' },
  { value: 'metric', label: 'Metric (M Profile)' },
  { value: 'npt', label: 'Pipe (NPT)' },
];
const TYPE_IDS = new Set(THREAD_TYPES.map((t) => t.value));
export const NPT_TAPER = TD.npt_taper_per_inch_on_diameter;   // on the diameter, per inch along the axis
export const PROFILE = TD.profile;

/** '1-1/4-7' -> '1-1/4'; '#10-24' -> '#10'; '1/2-13' -> '1/2' (the size is everything before the last dash). */
const sizeOfUnified = (s) => s.slice(0, s.lastIndexOf('-'));
/** A nominal size's number in inches, for ordering ('#10' -> 0.19 from its row, '1-1/4' -> 1.25, 'M6' -> 6 mm). */
function fracValue(s) {
  const m = /^(\d+)-(\d+)\/(\d+)$/.exec(s);
  if (m) return +m[1] + m[2] / m[3];
  const q = /^(\d+)\/(\d+)$/.exec(s);
  if (q) return q[1] / q[2];
  return Number(s) || 0;
}

function unifiedRows() {
  const base = (FI.unc_threads || []).map((r) => ({ size: r.size, d: r.d, tpi: r.tpi, series: r.series || 'UNC', tap_drill: r.tap_drill, tap_drill_dia: r.tap_drill_dia, verify: !!r.verify }));
  const have = new Set(base.map((r) => r.size));
  return [...base, ...TD.unified.filter((r) => !have.has(r.size))];
}

let CACHE = null;
function table() {
  if (CACHE) return CACHE;
  const rows = [];
  for (const r of unifiedRows()) {
    const P = 1 / r.tpi;
    rows.push({
      type: 'unified', size: sizeOfUnified(r.size), designation: `${r.size} ${r.series}`, series: r.series,
      d: r.d, pitch: P, tpi: r.tpi, tapDrill: r.tap_drill, tapDrillDia: r.tap_drill_dia,
      // basic minor diameter (the internal thread's smallest): d - 1.082532 P; an external thread's root a little below
      minor: r.d - 1.082532 * P, minorExt: r.d - 1.226869 * P, verify: !!r.verify,
    });
  }
  for (const r of TD.metric) {
    const P = r.pitch * MM;
    rows.push({
      type: 'metric', size: r.size, designation: `${r.size}x${r.pitch}`, series: r.series,
      d: r.d * MM, pitch: P, tpi: 1 / P, pitchMm: r.pitch, tapDrill: `${r.tap_drill_dia} mm`, tapDrillDia: r.tap_drill_dia * MM,
      minor: (r.d - 1.082532 * r.pitch) * MM, minorExt: (r.d - 1.226869 * r.pitch) * MM, verify: !!r.verify,
    });
  }
  for (const r of TD.npt) {
    const P = 1 / r.tpi;
    rows.push({
      type: 'npt', size: r.size, designation: `${r.size}-${r.tpi} NPT`, series: 'NPT',
      d: r.od, pitch: P, tpi: r.tpi, tapDrill: r.tap_drill, tapDrillDia: r.tap_drill_dia,
      e0: r.e0, l1: r.l1, l2: r.l2, height: TD.profile.npt_height_over_p * P, verify: !!r.verify,
    });
  }
  const order = (r) => (r.type === 'unified' ? r.d : r.type === 'metric' ? r.d : fracValue(r.size));
  CACHE = rows.sort((a, b) => (a.type === b.type ? order(a) - order(b) || b.pitch - a.pitch : 0));
  return CACHE;
}

const checkType = (type) => {
  if (!TYPE_IDS.has(type)) throw new Error(`Thread type "${type}": one of ${[...TYPE_IDS].join(', ')}`);
};

export function threadSizes(type) {
  checkType(type);
  const out = [];
  for (const r of table()) if (r.type === type && !out.includes(r.size)) out.push(r.size);
  return out;
}
export function threadDesignations(type, size) {
  checkType(type);
  return table().filter((r) => r.type === type && r.size === size).map((r) => r.designation);
}
export function threadRow(type, designation) {
  checkType(type);
  return table().find((r) => r.type === type && r.designation === designation) || null;
}
export function threadClasses(type, internal) {
  checkType(type);
  const c = type === 'unified' ? TD.unified_classes : type === 'metric' ? TD.metric_classes : null;
  return c ? c[internal ? 'internal' : 'external'].slice() : [];
}
export function defaultClass(type, internal) {
  checkType(type);
  const c = type === 'unified' ? TD.unified_classes : type === 'metric' ? TD.metric_classes : null;
  return c ? c.default[internal ? 'internal' : 'external'] : '';
}

/** The note a drawing writes for the thread: '1/4-20 UNC-2B', 'M6x1-6H', '1/2-14 NPT', with ' LH' for a left-hand thread. */
export function threadNote({ type, designation, cls, hand }) {
  const row = threadRow(type, designation);
  const name = row ? row.designation : String(designation || '');
  const c = type === 'npt' || !cls ? '' : `-${cls}`;
  return `${name}${c}${hand === 'left' ? ' LH' : ''}`;
}

/**
 * The designation of a thread type that fits a round face of diameter `dia`: for an outside thread the one whose major
 * diameter is nearest, for a hole the one whose tap drill is nearest (coarse before fine on a tie). Null when none of
 * the type is within 15 percent.
 */
export function nearestThread(type, dia, internal) {
  checkType(type);
  let best = null, bd = Infinity;
  for (const r of table()) {
    if (r.type !== type) continue;
    const want = type === 'npt' ? (internal ? r.tapDrillDia : r.d) : (internal ? r.tapDrillDia : r.d);
    const dd = Math.abs(want - dia);
    if (dd < bd - 1e-9) { bd = dd; best = r; }
  }
  return best && bd <= 0.15 * dia ? best.designation : null;
}

/** A pipe thread's pitch, major and minor diameters `depth` in from its large end (its gauge plane at the end). */
export function nptDiameters(row, depth = 0) {
  const e1 = row.e0 + NPT_TAPER * row.l1;   // pitch diameter at the hand-tight plane
  const pd = e1 - NPT_TAPER * depth;
  return { pitch: pd, major: pd + row.height, minor: pd - row.height };
}

/**
 * A spec as a feature keeps it, checked: { type, size, designation, cls, hand } -> the same with the row's numbers
 * (d, pitch, minor, tapDrillDia, the pipe numbers) and the note. Throws in words.
 */
export function threadSpec(o, internal) {
  const type = o?.type || 'unified';
  checkType(type);
  const row = threadRow(type, o.designation);
  if (!row) throw new Error(`Thread designation "${o.designation}" is not a ${THREAD_TYPES.find((t) => t.value === type).label} thread in the library`);
  const classes = threadClasses(type, internal);
  const cls = classes.length ? (o.cls && classes.includes(o.cls) ? o.cls : defaultClass(type, internal)) : '';
  if (o.cls && classes.length && !classes.includes(o.cls)) throw new Error(`Class "${o.cls}": one of ${classes.join(', ')} for ${internal ? 'a hole' : 'an outside thread'}`);
  const hand = o.hand === 'left' ? 'left' : 'right';
  return { ...row, cls, hand, internal: !!internal, note: threadNote({ type, designation: row.designation, cls, hand }) };
}

/**
 * A new Hole's sizes as expressions: the Simple hole's diameter is the clearance drill (the fit hole_defaults names)
 * of its screw in the parts library, to the nearest 1/64; the counterbore, countersink and depths from the data.
 */
export function holeDefaults() {
  const D = TD.hole_defaults;
  const row = (FI.unc_threads || []).find((r) => r.size === D.screw);
  const v = row?.[D.fit] ?? row?.d;
  const n = Math.round(v * 64), whole = Math.floor(n / 64), rest = n % 64;
  const g = (a, b) => (b ? g(b, a % b) : a);
  const frac = rest ? `${rest / g(rest, 64)}/${64 / g(rest, 64)}` : '';
  const dia = !rest ? `${whole}` : whole ? `${whole} ${frac}` : frac;
  const len = (x) => `${x} in`;
  return { dia: len(dia), cbDia: len(D.cb_dia), cbDepth: len(D.cb_depth), csDia: len(D.cs_dia), depth: len(D.depth), threadDepth: len(D.thread_depth) };
}
