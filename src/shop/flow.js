// SHOP workspace: the job flow — the design's pieces and the machines each one goes through on the shop floor, in
// the order the flat blank goes: cut (the shop's main cutting machine); a rectangular duct's panels then get their beads
// (when the beading rule asks for them), the seam's edges (the Pittsburgh pocket and the male edge), the TDC flanges
// on TDC / TDF ends and the liner pins, all on the flat blank, and only then the brake folds it; a round duct is
// rolled; then welding / assembly. Pure: the caller hands in what it reads from the design (no DOM, no three.js).
//
//   piecesOf({ bodies, nameOf, ductOf, process })  -> [{ id, name, kind, T, metal, size, route: [step] }]
//     bodies: app.bodyList (id, kind, meta), nameOf(id), ductOf(id) -> { fit, v, o, def } | null (a duct fitting's
//     sizes and options), process: the shop's main cutting process ('plasma' | 'laser' | 'punch')
//   step = { key, machine (type on the floor), label (shop words, for the bar) }
//   machineFor(layout, type) -> the id of the machine of that type on the floor (the first shown), or null
//   needsBeads(piece) -> true when a rectangular duct's panels want beads (forming.json beading: SMACNA's rule)
import FORMING from './forming.json' with { type: 'json' };

const BEAD = FORMING.beading;
const CUT_MACHINE = { plasma: 'plasma', laser: 'laser', punch: 'plasma' };
const CUT_WORD = { plasma: 'plasma', laser: 'laser' };
const PITTS = new Set(['pittsburgh', 'lg_pittsburgh']);
const WELDED = new Set(['butt_weld', 'lap_weld']);
const TDC = new Set(['tdc', 'tdf']);

const lined = (o) => !!o.liner && o.liner !== 'No Liner';

/**
 * Whether a rectangular duct's panels want beads: its widest side at least the beading width, that side times the
 * duct's length more than the unbraced panel area, 20 gauge or lighter, not lined (forming.json beading).
 */
export function needsBeads(piece) {
  const d = piece?.duct;
  if (!d || d.def?.family === 'round') return false;
  const o = d.o || {}, v = d.v || {};
  if (lined(o)) return false;
  const ga = Number.parseFloat(o.gauge);
  if (!(ga >= BEAD.maxGauge)) return false;               // heavier than the rule's gauge (or not known)
  const wide = Math.max(v.W || 0, v.D || 0, v.W2 || 0, v.D2 || 0), long = v.L || 0;
  return wide >= BEAD.minWidth && wide * long > BEAD.minArea;
}

/** The steps of one piece, in shop order. */
export function routeOf(piece, { process = 'plasma' } = {}) {
  const cut = CUT_MACHINE[process] || 'plasma';
  const steps = [];
  const add = (key, machine, label) => steps.push({ key, machine, label });
  if (piece.kind === 'sheet') {
    add('cut', cut, `Cut · ${CUT_WORD[cut]}`);
    add('brake', 'brake', 'Press brake');
    add('assemble', 'weldTable', 'Weld + assemble');
    return steps;
  }
  if (piece.kind === 'duct') {
    const o = piece.duct?.o || {};
    const round = piece.duct?.def?.family === 'round';
    add('cut', cut, `Cut · ${CUT_WORD[cut]}`);
    if (round) {
      // a round duct has no TDC flange; a lined one gets its pins on the flat blank before it is rolled
      if (lined(o)) add('pins', 'pinSpotter', 'Liner pins');
      add('rolls', 'rolls', 'Rolls');
    } else {
      // everything the flat blank gets before the brake folds it
      if (needsBeads(piece)) add('beads', 'beader', 'Beads');
      if (PITTS.has(o.seam)) { add('lock', 'pittsburgh', 'Pittsburgh'); add('edge', 'edger', 'Male edge'); }
      if (TDC.has(o.endA) || TDC.has(o.endB)) add('tdc', 'tdc', 'TDC flanges');
      if (lined(o)) add('pins', 'pinSpotter', 'Liner pins');
      add('brake', 'brake', 'Press brake');
    }
    add('assemble', 'weldTable', WELDED.has(o.seam) ? 'Weld + assemble' : 'Assemble');
    return steps;
  }
  if (piece.kind === 'frame') {
    add('assemble', 'weldTable', 'Weld + assemble');
    return steps;
  }
  return steps;
}

/** The design's pieces the shop makes (sheet metal, duct fittings, frame members), with their routes. */
export function piecesOf({ bodies = [], nameOf = (id) => id, ductOf = () => null, process = 'plasma', visible = () => true }) {
  const out = [];
  for (const b of bodies) {
    if (!['sheet', 'duct', 'frame'].includes(b.kind) || !visible(b.id)) continue;
    const p = { id: b.id, name: nameOf(b.id), kind: b.kind, T: null, metal: '', size: '' };
    if (b.kind === 'sheet') {
      const s = b.meta?.sheet || {};
      p.T = s.T || null;
      p.metal = [s.gauge ? `${s.gauge} ga` : null, s.material || s.name || null].filter(Boolean).join(' ');
      p.material = s.material || s.name || '';
    } else if (b.kind === 'duct') {
      const d = ductOf(b.id);
      p.duct = d;
      p.T = b.meta?.duct?.T || null;
      p.metal = d?.o ? `${d.o.gauge} ga ${d.materialLabel || d.o.material || ''}`.trim() : '';
      p.material = d?.materialLabel || d?.o?.material || 'Galvanized';
      p.size = d?.size || '';
    } else {
      p.metal = b.meta?.member?.label || b.nameHint || '';
    }
    p.route = routeOf(p, { process });
    out.push(p);
  }
  return out;
}

/** The machine of a type standing on the floor (the first one listed and shown: a hidden one is not used), or null. */
export function machineFor(layout, type) {
  return layout?.machines?.find((m) => m.type === type && !m.hidden)?.id ?? null;
}
