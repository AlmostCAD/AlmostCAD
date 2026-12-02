// Temporary Hide/Isolate on a shop drawing's duct plans (0.75.0, update C2; pure, Node-tested): what is hidden
// or isolated on a sheet while you work - by element, category or system - and never printed: the sheet on screen is
// drawn with it, the PDF, the DXF, the set's issue and the sheet pictures without it. It is the session's, not saved.
//
//   TEMP_CATS -> the categories, in the usual words: Ducts, Duct Fittings, Duct Accessories, Flex Ducts, Air Terminals,
//       Mechanical Equipment, Duct Tags (the plan's labels), Background (the architecture under the duct)
//   catOf(kind) -> a plan item's or a shop piece's category (ductplan.js / geometry.js kinds)
//   elemOf(x, ids) -> an element's id: 'p:<model piece id>' for a piece (x.mi with ids = modelPieceIds(model), or a
//       shop piece's x.mid), else 'k:<key>|<kind>' for a part (a box, an air device, a unit, its flex)
//   emptyTemp() -> { hide: { elems, cats, sys }, iso: null | { elems | cats | sys } }
//   applyTemp(t, how, { elems, cats, sys }) -> a new state: 'hideElem' | 'hideCat' | 'hideSys' add to what is hidden;
//       'isoElem' | 'isoCat' | 'isoSys' isolate (one isolation at a time: a second replaces the first);
//       'reset' clears it
//   tempOn(t) -> whether anything is hidden or isolated
//   shows(t, { elem, cat, sys }) -> whether a piece or part is drawn: not hidden, and inside the isolation when there
//       is one
//   labelShows(t, piece) -> a duct label: its piece drawn, and Duct Tags neither hidden nor left out of an isolation of
//       categories (an element or a system isolated keeps its own labels; Duct Tags isolated show every label whose
//       piece is not hidden)
//   labelVisible(t, L, piece, partShown) -> a label on the plan: the label itself hidden or isolated as an element
//       ('l:<label id>', a label picked), else labelShows - a device's, box's or unit's tag (no piece) with its part
//       (partShown) unless Duct Tags are isolated
//   bgShows(t) -> the background: Background not hidden, and no isolation unless of Background itself
//   tempSig(t) -> the state written out (a view's cache key)

export const TEMP_CATS = {
  ducts: 'Ducts', fittings: 'Duct Fittings', accessories: 'Duct Accessories', flex: 'Flex Ducts', terminals: 'Air Terminals',
  equipment: 'Mechanical Equipment', labels: 'Duct Tags', background: 'Background',
};

const KIND_CAT = {
  straight: 'ducts', riser: 'ducts', joint: 'ducts', drop: 'ducts',
  elbow: 'fittings', transition: 'fittings', offset: 'fittings', tee: 'fittings', cap: 'fittings', collar: 'fittings', open: 'fittings', wye: 'fittings', cross: 'fittings', boot: 'fittings', devcol: 'fittings',
  accessory: 'accessories',
  flex: 'flex',
  diffuser: 'terminals', grille: 'terminals', louver: 'terminals', device: 'terminals',
  vav: 'equipment', unit: 'equipment', rtu: 'equipment', screen: 'equipment', roofvent: 'equipment', roofpatch: 'equipment', raincap: 'equipment',
};

/** A kind's category (an unknown duct kind is a fitting). */
export const catOf = (kind) => KIND_CAT[kind] || 'fittings';

/** An element's id (see the header). */
export function elemOf(x, ids = null) {
  if (!x) return '';
  if (x.mid) return `p:${x.mid}`;
  if (Number.isInteger(x.mi) && ids?.[x.mi]) return `p:${ids[x.mi]}`;
  return `k:${x.key || ''}|${x.kind || ''}`;
}

export const emptyTemp = () => ({ hide: { elems: [], cats: [], sys: [] }, iso: null });

const uniq = (a) => [...new Set((a || []).filter((x) => x !== '' && x != null))];

/** A new state with what is hidden, isolated or reset (see the header). */
export function applyTemp(t, how, { elems = [], cats = [], sys = [] } = {}) {
  const s = t ? { hide: { elems: [...(t.hide?.elems || [])], cats: [...(t.hide?.cats || [])], sys: [...(t.hide?.sys || [])] }, iso: t.iso ? { ...t.iso } : null } : emptyTemp();
  if (how === 'reset') return emptyTemp();
  if (how === 'hideElem') s.hide.elems = uniq([...s.hide.elems, ...elems]);
  else if (how === 'hideCat') s.hide.cats = uniq([...s.hide.cats, ...cats]);
  else if (how === 'hideSys') s.hide.sys = uniq([...s.hide.sys, ...sys]);
  else if (how === 'isoElem') s.iso = { elems: uniq(elems) };
  else if (how === 'isoCat') s.iso = { cats: uniq(cats) };
  else if (how === 'isoSys') s.iso = { sys: uniq(sys) };
  if (s.iso && !Object.values(s.iso).some((a) => a?.length)) s.iso = null;
  return s;
}

/** Whether anything is hidden or isolated. */
export const tempOn = (t) => !!t && (!!t.iso || !!(t.hide?.elems?.length || t.hide?.cats?.length || t.hide?.sys?.length));

/** Whether it is drawn (see the header). */
export function shows(t, { elem = null, cat = null, sys = null } = {}) {
  if (!tempOn(t)) return true;
  const H = t.hide || {};
  if (elem && H.elems?.includes(elem)) return false;
  if (cat && H.cats?.includes(cat)) return false;
  if (sys && H.sys?.includes(sys)) return false;
  const I = t.iso;
  if (!I) return true;
  if (I.cats) return !!cat && I.cats.includes(cat);
  if (I.elems) return !!elem && I.elems.includes(elem);
  if (I.sys) return !!sys && I.sys.includes(sys);
  return true;
}

/** Hidden by what is hidden (not by an isolation). */
const hiddenBy = (H, x) => !!H && ((x.elem && H.elems?.includes(x.elem)) || (x.cat && H.cats?.includes(x.cat)) || (x.sys && H.sys?.includes(x.sys)));

/** Whether a duct label is drawn (see the header). */
export function labelShows(t, piece) {
  if (!tempOn(t)) return true;
  if (t.hide?.cats?.includes('labels')) return false;
  const x = piece ? { elem: elemOf(piece), cat: catOf(piece.kind), sys: piece.sys || null } : null;
  if (t.iso?.cats) {
    if (!t.iso.cats.includes('labels')) return false;
    // (the tags isolated: every tag, but not of what is hidden)
    return !x || !hiddenBy(t.hide, x);
  }
  return !x || shows(t, x);
}

/** Whether a label on the plan is drawn (see the header). */
export function labelVisible(t, L, piece = null, partShown = true) {
  if (!tempOn(t)) return true;
  const le = L?.id ? `l:${L.id}` : null;
  if (le && t.hide?.elems?.includes(le)) return false;
  if (le && t.iso?.elems?.includes(le)) return true;
  if (!labelShows(t, piece)) return false;
  return !!piece || partShown || !!t.iso?.cats?.includes('labels');
}

/** Whether the background (the architecture) is drawn (see the header). */
export function bgShows(t) {
  if (!tempOn(t)) return true;
  if (t.hide?.cats?.includes('background')) return false;
  return !t.iso || !!t.iso.cats?.includes('background');
}

/** The state written out. */
export const tempSig = (t) => (tempOn(t) ? JSON.stringify([t.hide?.elems || [], t.hide?.cats || [], t.hide?.sys || [], t.iso || null]) : '');
