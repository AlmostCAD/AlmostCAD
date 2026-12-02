// Revit ducts at their real size (0.101.0): a duct as the Revit reader (rvt-rs 0.15.0, vendor/rvt) writes it, rebuilt
// from what Revit says it is. Shared by AlmostTakeoff's model reading (ifc.js: the takeoff, the Building Model window,
// AlmostCAD's Open Takeoff) and AlmostCAD's other trades' models (src/takeoff/ifcmesh.js: Load Model). Pure; Node-tested.
//
// What rvt-rs gives for a duct (its source at v0.15.0: src/ifc/export_content.rs, step_writer.rs; RE-134, RE-138, RE-171):
//   - its body is the box Revit keeps for it, square to the model (BodySource "partition_element_record_bbox",
//     ProfileResolved false): right for a duct along a model axis (its section by its length), but a duct turned in plan
//     or sloped comes in as the bigger box round it, and a round duct as a square one. Its own width and height
//     (m_dWidthOrDiameter, m_dHeight) are read on Revit 2025 files but not written.
//   - its two connectors as ports (connector 0 and 1, "Port_<id>_<index>"), placed where rvt-rs knows the point: a 2025
//     duct along a model axis at its two ends; a fitting's, air device's or unit's connector through its transform
//     (2024 / 2025), and a duct's port joined to a placed one takes its point. A turned duct's own ends are not read.
//   - its length along a model axis (Qto_DuctSegmentBaseQuantities.Length, 2025), its type's shape
//     (Pset_DuctSegmentTypeCommon.Shape ROUND / RECTANGULAR / FLATOVAL) and its family in its name ("Round Duct",
//     "Rectangular Duct", "Oval Duct") where its type is read (2025), its connections port to port.
// So: the duct's line runs between its two ends - its ports, or one port and the box's middle (the box of a straight duct
// is centred on its middle) -, and its size is the section that makes Revit's box round that line, in the shape Revit
// says; a duct along a model axis with no port placed takes its line from its length. A duct with none of these keeps
// its box (the caller's reading as before) and is counted so.
//
//   isRecordBox(props)                      its body is the record's box (not a shape rvt-rs drew)
//   revitShape(props, words)                'round' | 'rect' | 'oval' | null: the shape Revit says its type has
//   rebuildDuct({ box, ports, length, size, shape }) -> { a, b, u, across, up, size: { shape, w, d }, how } | null
//     box { min, max } and ports [{ p, name? }] in feet, length feet (or null), size { shape, w, d } inches from its own
//     parameters (or null); a, b its ends (feet), u along it, across (level, square to it) and up its section's axes,
//     size inches (w across, d up), how 'ports' | 'length' | 'size'.

/** BodySource words of a body that is the record's box (rvt-rs: partition_element_record_bbox, …_turned_box). */
const RECORD_BOX = /bbox|bounding|turned_box/i;
/** How close a port must lie to its duct's box, feet (the box's faces hold its ends' middles). */
const ON_BOX = 0.1;
/** Within this of a model axis (cos 0.5 degree) a duct runs along it: its box's two sides across are its section. */
const SQUARE = Math.cos((0.5 * Math.PI) / 180);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mulS = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Its body is the record's box: BodySource says so (as round 9 #82 read it: a ProfileResolved read from IFC, .T. or .F.,
 * does not change it - rvt-rs's box stays a box square to the model, the plan outline it resolves is drawn upright).
 */
export function isRecordBox(props) {
  return RECORD_BOX.test(String(props?.BodySource || '')) && props?.ProfileResolved !== true;
}

/**
 * The shape Revit says a duct's type has: Pset_DuctSegmentTypeCommon.Shape (ROUND, RECTANGULAR, FLATOVAL / OVAL), else
 * its family (Revit names a duct "<Round | Rectangular | Oval> Duct:<type>:<id>"; rvt-rs writes the family when it reads
 * the type), else null (not said: the reader keeps its own rule).
 */
export function revitShape(props = {}, words = '') {
  const s = String(props.Shape ?? '').toUpperCase();
  if (/ROUND|CIRC/.test(s)) return 'round';
  if (/OVAL/.test(s)) return 'oval';
  if (/RECT/.test(s)) return 'rect';
  const fam = `${props.FamilyName ?? props.Family ?? ''} ${words}`;
  if (/\bround duct\b/i.test(fam)) return 'round';
  if (/\b(flat )?oval duct\b/i.test(fam)) return 'oval';
  if (/\brectangular duct\b/i.test(fam)) return 'rect';
  return null;
}

/** A port's connector index from rvt-rs's name for it ("Port_2002_1", "InPort_…", "OutPort_…"), or null. */
const indexOf = (port) => { const m = /^(?:In|Out)?Port_\d+_(\d+)$/i.exec(String(port?.name || '')); return m ? Number(m[1]) : null; };
/** How far a fit may be off, feet: 1/2" and 0.2% of the box's longest side (rvt-rs writes its numbers to a micron). */
const fitTol = (ext) => 1 / 24 + 0.002 * Math.max(...ext);

/**
 * The section (w across, d up, feet) whose sweep from one end to the other makes the box: a rectangle (or a flat oval,
 * whose level width reaches the box the same way) has its corners on it, a round duct its circle. -> { w, d, across,
 * up } or null when no section fits the box within tol (the box is not this duct's: leave it).
 */
function sectionIn(ext, u, L, shape, tol) {
  const r = [0, 1, 2].map((k) => ext[k] - L * Math.abs(u[k]));
  if (Math.abs(u[2]) > 0.98) return null; // (upright and not square to the model: its section's turn is not in the box)
  const across = unit([-u[1], u[0], 0]);
  const up = cross(across, u);
  if (shape === 'round') {
    const s = u.map((c) => Math.sqrt(Math.max(0, 1 - c * c)));
    const D = (s[0] * r[0] + s[1] * r[1] + s[2] * r[2]) / (s[0] ** 2 + s[1] ** 2 + s[2] ** 2);
    if (!(D > 0) || r.some((v, k) => Math.abs(s[k] * D - v) > tol)) return null;
    return { w: D, d: D, across, up };
  }
  const A = across.map(Math.abs), B = up.map(Math.abs);
  const aa = A[0] * A[0] + A[1] * A[1] + A[2] * A[2], bb = B[0] * B[0] + B[1] * B[1] + B[2] * B[2];
  const ab = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
  const ar = A[0] * r[0] + A[1] * r[1] + A[2] * r[2], br = B[0] * r[0] + B[1] * r[1] + B[2] * r[2];
  const det = aa * bb - ab * ab;
  if (Math.abs(det) < 1e-12) return null;
  const w = (ar * bb - br * ab) / det, d = (aa * br - ab * ar) / det;
  if (!(w > 0) || !(d > 0) || r.some((v, k) => Math.abs(A[k] * w + B[k] * d - v) > tol)) return null;
  return { w, d, across, up };
}

/** A duct along model axis k: its box's two sides across are its section (upright: both level, x then y). */
function squareSection(ext, k) {
  if (k === 2) return { w: ext[0], d: ext[1], across: [1, 0, 0], up: [0, 1, 0] };
  const j = k === 0 ? 1 : 0;
  return { w: ext[j], d: ext[2], across: j === 0 ? [1, 0, 0] : [0, 1, 0], up: [0, 0, 1] };
}

/** A section in feet as a size in inches, in Revit's shape (round: its diameter; else w x d). */
const sizeOf = (sec, shape) => {
  if (shape === 'round') { const D = ((sec.w + sec.d) / 2) * 12; return { shape: 'round', w: D, d: D }; }
  return { shape: shape === 'oval' ? 'oval' : 'rect', w: sec.w * 12, d: sec.d * 12 };
};

/** The duct from one end to the other, if the box is its box: { a, b, u, across, up, size } or null. */
function between(p, q, box, ext, shape, tol) {
  const d = sub(q, p);
  const L = len(d);
  if (!(L > 1e-3)) return null;
  const u = mulS(d, 1 / L);
  const k = [0, 1, 2].reduce((m, j) => (Math.abs(u[j]) > Math.abs(u[m]) ? j : m), 0);
  if (Math.abs(u[k]) >= SQUARE) {
    // along a model axis: its ends at the box's two faces that way (as round 9 #82 read it), its section the box's sides
    if (Math.abs(Math.min(p[k], q[k]) - box.min[k]) > ON_BOX || Math.abs(Math.max(p[k], q[k]) - box.max[k]) > ON_BOX) return null;
    const sec = squareSection(ext, k);
    return { a: p.slice(), b: q.slice(), u, across: sec.across, up: sec.up, size: sizeOf(sec, shape) };
  }
  const sec = sectionIn(ext, u, L, shape, tol);
  return sec ? { a: p.slice(), b: q.slice(), u, across: sec.across, up: sec.up, size: sizeOf(sec, shape) } : null;
}

/** The one side of the box left when the other two are the section: [k] or none. */
const sideLeft = (ext, test) => [0, 1, 2].filter((k) => test(k));

export function rebuildDuct({ box, ports = [], length = null, size = null, shape = null } = {}) {
  if (!box) return null;
  const ext = [0, 1, 2].map((k) => box.max[k] - box.min[k]);
  if (ext.some((v) => !(v > 0))) return null;
  const c = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2);
  const tol = fitTol(ext);
  const inBox = (p) => [0, 1, 2].every((k) => p[k] >= box.min[k] - ON_BOX && p[k] <= box.max[k] + ON_BOX);
  // its own two connectors (0 and 1: its ends; a tap's connector on its side is another), placed and on its box
  const placed = ports.filter((x) => Array.isArray(x?.p) && x.p.every(Number.isFinite) && inBox(x.p));
  const named = placed.filter((x) => indexOf(x) !== null);
  // (in the order of their connectors: connector 0 is where Revit's duct starts)
  const ends = named.length ? named.filter((x) => indexOf(x) <= 1).sort((x, y) => indexOf(x) - indexOf(y)) : placed;
  const done = (r, how) => ({ ...r, size: size || r.size, how });
  if (ends.length >= 2) {
    // the two farthest apart (its ends), checked by the box's middle: a straight duct's box is centred on its middle
    let best = null;
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) { const L = len(sub(ends[j].p, ends[i].p)); if (!best || L > best.L) best = { i, j, L }; }
    const [p, q] = [ends[best.i].p, ends[best.j].p];
    const mid = mulS(add(p, q), 0.5);
    const r = len(sub(mid, c)) <= tol ? between(p, q, box, ext, shape, tol) : null;
    if (r) return done(r, 'ports');
  }
  // one end: the other is as far past the box's middle (a duct's connector 1 is its far end: it runs to it)
  for (const x of ends.length >= 2 ? ends : ends.slice(0, 1)) {
    const far = sub(mulS(c, 2), x.p);
    const r = indexOf(x) === 1 ? between(far, x.p, box, ext, shape, tol) : between(x.p, far, box, ext, shape, tol);
    if (r) return done(r, 'ports');
  }
  const along = (k) => { const a = c.slice(), b = c.slice(); a[k] = box.min[k]; b[k] = box.max[k]; const sec = squareSection(ext, k); return { a, b, u: [0, 1, 2].map((j) => (j === k ? 1 : 0)), across: sec.across, up: sec.up, size: sizeOf(sec, shape) }; };
  // its length (a duct along a model axis): the one side of the box that long
  if (length > 0) {
    const ks = sideLeft(ext, (k) => Math.abs(ext[k] - length) <= Math.max(0.05, tol));
    if (ks.length === 1) return done(along(ks[0]), 'length');
  }
  // its size from its own parameters: the one side its section leaves
  if (size?.w > 0) {
    const w = size.w / 12, d = (size.d || size.w) / 12;
    const near = (x, y) => Math.abs(x - y) <= Math.max(0.05, tol);
    const ks = sideLeft(ext, (k) => { const [i, j] = [0, 1, 2].filter((m) => m !== k); return (near(ext[i], w) && near(ext[j], d)) || (near(ext[i], d) && near(ext[j], w)); });
    if (ks.length === 1) return done(along(ks[0]), 'size');
  }
  return null;
}

// ── Revit's own sizes (0.101.1) ──────────────────────────────────────────────────────────────────────────────────────
// rvt-rs 0.16.1 reads the parameters Revit saved for an element (savedParameters: { "<ElementId>": [entry] }). It names
// no built-in parameter (a built-in keeps its negative id and no name, rvt-rs issue #255), so which ids are a duct's Width,
// Height and Diameter is learned from THIS file: the ducts rebuilt from their connectors have sizes that are exact, and
// an id is the width when, on every such rectangular / oval duct that has it, its length is that duct's width (within
// 1/32"), and on at least two of them; the same for the height, and for the diameter on round ducts. Revit's Equivalent
// and Hydraulic Diameter are decoys: they equal a round duct's diameter, but not a rectangular duct's width.
//
//   paramLengths(entries) -> Map(id -> inches)         a duct's length parameters (its own, else its type's)
//   learnSizeParams(samples) -> { width, height, diameter, diameterOnRect } | null
//        samples [{ shape: 'rect' | 'oval' | 'round', w, d (inches, rebuilt from the connectors), lengths: Map }]
//   ownSizeOf(lengths, learned, said) -> { shape, w, d } | null   the duct's size as Revit says it

/** Within this of the rebuilt size, inches, a parameter is that size. */
export const SIZE_TOL = 1 / 32;
/** At least this many ducts must show a parameter for it to count as a size. */
const MIN_SAMPLES = 2;

/** An entry's length in inches (rvt-rs gives a length in feet as `value` and in metres as `si_value`), or null. */
function lengthIn(x) {
  if (!x || x.storage_type !== 'Double') return null;
  if (Number.isFinite(x.si_value) && (x.si_unit == null || x.si_unit === 'm')) return x.si_value / 0.0254;
  return null;
}

/** A duct's length parameters by their id, in inches: the element's own, else its type's. -> Map(string -> number) */
export function paramLengths(entries) {
  const out = new Map(), own = new Set();
  for (const x of Array.isArray(entries) ? entries : []) {
    const v = lengthIn(x);
    if (v === null || x.parameter_id == null) continue;
    const id = String(x.parameter_id);
    const inst = x.level === 'instance';
    if (out.has(id) && (own.has(id) || !inst)) continue;
    out.set(id, v);
    if (inst) own.add(id);
  }
  return out;
}

/** The ids whose length is `of(sample)` on every sample that has them, on at least MIN_SAMPLES of them (sorted). */
function matching(samples, of) {
  const hits = new Map(), bad = new Set();
  for (const s of samples) {
    const want = of(s);
    for (const [id, v] of s.lengths) { if (Math.abs(v - want) <= SIZE_TOL) hits.set(id, (hits.get(id) || 0) + 1); else bad.add(id); }
  }
  return [...hits].filter(([id, n]) => n >= MIN_SAMPLES && !bad.has(id)).sort((p, q) => q[1] - p[1] || Number(p[0]) - Number(q[0])).map(([id]) => id);
}

export function learnSizeParams(samples = []) {
  const flat = samples.filter((s) => s && (s.shape === 'rect' || s.shape === 'oval') && s.lengths?.size);
  const round = samples.filter((s) => s && s.shape === 'round' && s.lengths?.size);
  let width = matching(flat, (s) => s.w), height = matching(flat, (s) => s.d);
  // (an id that fits both is no telling of the two: every duct seen was square, or it is a decoy such as Hydraulic Diameter)
  const both = new Set(width.filter((id) => height.includes(id)));
  width = width.filter((id) => !both.has(id)); height = height.filter((id) => !both.has(id));
  const dia = matching(round, (s) => s.w);
  // (the diameter a rectangular duct has too is Equivalent / Hydraulic Diameter: the one it does not have is preferred)
  const onFlat = new Set(flat.flatMap((s) => [...s.lengths.keys()]));
  const alone = dia.filter((id) => !onFlat.has(id));
  const diameter = (alone.length ? alone : dia)[0] ?? null;
  const out = { width: width[0] ?? null, height: height[0] ?? null, diameter, diameterOnRect: diameter !== null && onFlat.has(diameter) };
  const wh = out.width !== null && out.height !== null;
  if (!wh) { out.width = null; out.height = null; }
  return wh || diameter !== null ? out : null;
}

/**
 * A duct's size as Revit says it: its Width and Height (a flat oval where its type says so, else rectangular), else, with
 * a Diameter and no Width / Height, round. `said` is the shape its type says (revitShape), or null.
 */
export function ownSizeOf(lengths, learned, said = null) {
  if (!learned || !lengths) return null;
  const w = learned.width !== null ? lengths.get(learned.width) : undefined;
  const h = learned.height !== null ? lengths.get(learned.height) : undefined;
  if (w > 0 && h > 0) return { shape: said === 'oval' ? 'oval' : 'rect', w, d: h };
  const D = learned.diameter !== null ? lengths.get(learned.diameter) : undefined;
  // (a diameter that rectangular ducts have as well is read only for a duct whose type says round)
  if (D > 0 && said !== 'rect' && said !== 'oval' && (!learned.diameterOnRect || said === 'round')) return { shape: 'round', w: D, d: D };
  return null;
}
