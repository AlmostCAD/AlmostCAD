// Info card of a library part (bottom left, like the duct card): what it is, its standard and key sizes, tap drill and
// clearance holes, how the hole it sits in fits, weight, how many the design uses, and supplier searches. A
// McMaster-Carr part's card (0.10) says the same from what is known of it — its number, description, measured size,
// material — and opens its page on McMaster-Carr in the web browser.
import { h, iconEl, showMenu, toast } from '../ui/dom.js';
import { frameWindow } from '../ui/winframe.js';
import { host } from '../io/host.js';
import { normalizeSpec, partInfo, partFamily, holeFit, PART_MATERIALS, partSearchText, inchText, decText, partWeight } from './catalog.js';
import { fmtWeight } from './bom.js';
import { mcmasterUrl, MCMASTER } from './mcmaster.js';

/**
 * Supplier searches for a part, opened in the browser (https only). A web search limited to the supplier's site always
 * lands on a results page, whatever the supplier's own search address is this year.
 */
const siteSearch = (site) => (q) => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${q}`)}`;
export const SUPPLIERS = [
  { label: 'McMaster-Carr', url: siteSearch('mcmaster.com') },
  { label: 'Fastenal', url: siteSearch('fastenal.com') },
  { label: 'Grainger', url: siteSearch('grainger.com') },
];

const FIT_WORDS = { close: 'close fit', normal: 'normal fit', loose: 'loose (oversize) fit', tight: 'smaller than the screw', tapped: 'tap drill size (tap it)' };

/** One fact row of a card: name, value. */
const kv = (k, v) => h('div', { class: 'dc-row' }, h('span', { class: 'dc-k' }, k), h('span', { class: 'dc-v' }, v));
/** The card menu's Copy Description (the parts list's words). */
const copyDescription = (p) => ({ label: 'Copy Description', icon: 'copy', action: () => { navigator.clipboard?.writeText(p.desc).then(() => toast('Description copied', 'ok', 1500)).catch(() => toast(p.desc, 'info', 5000)); } });

/** The library part body the selection is on (a face / edge / body pick of it), or null. */
export function selectedPart(app) {
  // a selected duct fitting keeps its own card in that corner
  if (app.selection.some((s) => s.bodyId && app.vp.bodies.get(s.bodyId)?.kind === 'duct')) return null;
  const it = app.selection.find((s) => s.bodyId && app.vp.bodies.get(s.bodyId)?.meta?.part);
  return it ? it.bodyId : null;
}

/** Show (or remove) the card for the current selection. */
export function showPartCard(app) {
  app._partCard?.remove();
  app._partCard = null;
  const id = app.mode === 'model' && !app.command && app.workspace === 'design' ? selectedPart(app) : null;
  if (!id) return;
  const b = app.vp.bodies.get(id);
  const p = b?.meta?.part;
  if (!p) return;
  if (p.family === 'mcmaster') { mcmasterCard(app, p); return; }
  let spec;
  try { spec = normalizeSpec(p); } catch { return; }
  const fam = partFamily(spec.family);
  const info = partInfo(spec);
  // the line under the name says the standard, or who makes a strut or hanger part ("Unistrut"), and the finish
  const maker = info.find((f) => f.k === 'Maker')?.v;
  const facts = info.filter((f) => f.k !== 'Standard' && f.k !== 'Material' && f.k !== 'Maker');
  const same = [...app.vp.bodies.values()].filter((x) => x.meta?.part?.desc === p.desc).length;
  const mat = PART_MATERIALS[spec.material];
  const each = partWeight(spec, p.volume);
  const rows = [
    h('div', { class: 'fc-size' }, p.name.replace(/, [^,]*$/, '')),
    h('div', { class: 'fc-sub' }, [maker || fam.standard, mat?.label].filter(Boolean).join(' · ')),
    ...facts.map((f) => kv(f.k, f.v)),
  ];
  if (p.hole && p.role === 'part') {
    const fit = holeFit(spec.size, p.hole);
    // inch hardware, written like its facts: the drilled hole as a decimal, the stack it clamps as a fraction
    rows.push(h('div', { class: 'dc-sd' }, `Hole ${decText(p.hole)}${fit ? `: ${FIT_WORDS[fit]} for ${spec.size}` : ''}${p.grip ? ` · clamps ${inchText(p.grip)}` : ''}`));
  }
  rows.push(h('div', { class: 'fc-sub' }, `${each !== null ? `${fmtWeight(each)} lb each · ` : ''}${same} in this design`));
  const find = h('span', { class: 'dc-link', title: 'Find it at a supplier' }, iconEl('search'));
  find.onclick = () => {
    const q = partSearchText(spec);
    showMenu([
      { head: 'Search suppliers' },
      ...SUPPLIERS.map((s) => ({ label: s.label, icon: 'search', action: () => { host.openExternal(s.url(q)).catch((e) => toast(e.message, 'error')); } })),
      { sep: true },
      copyDescription(p),
    ], { anchor: find, align: 'right' });
  };
  const head = h('div', { class: 'fc-head' }, iconEl(fam.icon), h('span', null, fam.label.toUpperCase()), h('span', { class: 'spacer' }), find);
  placeCard(app, head, rows);
}

/** The card in its corner (moves, resizes, remembered like every card). */
function placeCard(app, head, rows) {
  const card = h('div', { class: 'flat-card part-card' }, head, ...rows);
  app.ui.canvasWrap.append(card);
  frameWindow(card, head, { key: 'card', sizeKey: 'card:part', minW: 220, minH: 80, wrap: true });
  app._partCard = card;
}

/** A McMaster-Carr part: its description, number and material, measured size, the hole it sits in, weight, count. */
function mcmasterCard(app, p) {
  const same = [...app.vp.bodies.values()].filter((x) => x.meta?.part?.desc === p.desc).length;
  const rows = [
    h('div', { class: 'fc-size' }, p.descText || p.name),
    h('div', { class: 'fc-sub' }, [p.pn ? `${MCMASTER} ${p.pn}` : MCMASTER, p.matLabel].filter(Boolean).join(' · ')),
  ];
  if (p.size) rows.push(kv('Size', p.size));
  if (p.file) rows.push(kv('File', p.file));
  if (p.hole) rows.push(h('div', { class: 'dc-sd' }, `Hole ${decText(p.hole)}`));
  // a weight only when the description says what it is made of
  const each = p.density ? p.volume * p.density : null;
  rows.push(h('div', { class: 'fc-sub' }, `${each !== null ? `${fmtWeight(each)} lb each · ` : ''}${same} in this design`));
  const find = h('span', { class: 'dc-link', title: 'Find it on McMaster-Carr' }, iconEl('search'));
  find.onclick = () => {
    showMenu([
      { head: p.pn || MCMASTER },
      { label: 'Open on McMaster-Carr', icon: 'link', action: () => { host.openExternal(mcmasterUrl(p.pn)).catch((e) => toast(e.message, 'error')); } },
      { sep: true },
      copyDescription(p),
    ], { anchor: find, align: 'right' });
  };
  const head = h('div', { class: 'fc-head' }, iconEl('pt-mcm'), h('span', null, MCMASTER.toUpperCase()), h('span', { class: 'spacer' }), find);
  placeCard(app, head, rows);
}
