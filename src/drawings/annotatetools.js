// DRAWING's annotations on a duct plan (0.78.0, update D2): Spot Elevation tags a piece's top and bottom at a click, Tag All Not Tagged
// fills in missing numbers and sizes. Spot Elevation, Tag (Tag by
// Category) and Tag All Not Tagged, for the shop drawing's plan.
//
//   spotTool(app) - click a duct: its elevation where it is clicked (the center line), its top, bottom or both, from the
//     finished floor; with a leader click again where the words go. A sheet dimension of kind 'spot' (spots.js) that
//     follows the duct's height. Esc ends.
//   editSpot(app, dm) - a spot's Display Elevations, its values' prefixes and suffixes, leader, shoulder, orientation.
//   tagTool(app) - click a piece, an air device, a box or a unit: its label comes back (tagging.js), with a leader of a
//     set length when asked, along the duct, horizontal or vertical. Esc ends.
//   tagAllCmd(app) - Tag All Not Tagged: every piece, stretch, air device, box and unit of the sheet's duct plans (or only
//     the ones picked) that has no label of the categories asked for gets one, in one undo step.
import { h, modal, toast } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { did } from './model.js';
import { ductLines, tAlong } from './plandims.js';
import { SPOT_SHOWS, SPOT_INDICATORS, spotValues, spotLines } from './spots.js';
import { TAG_CATS, TAG_ORIENTS, tagIdsOf, untagged, tagOverride } from './tagging.js';
import { itemMarkup } from './ductsheet.js';
import { shopPieceAt } from './ductpick.js';
import { LABEL_STYLE } from './ductlabels.js';
import { spotAnchorOn, spotRecord, tagInfo, applyTags, tagAllPlan, applyTagAll, repeatOf, rotOf as rotOfOrient } from './annotops.js';

const ws = (app) => app.drawingWs;
const HOV = '#2f8fd8';
// where a spot with no leader puts its words: this far right of its point (paper inches), astride its level
const BARE_DX = 0.12;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();

/** Can the sheet's duct be annotated: a takeoff, a duct plan on this sheet. A toast says why not. */
function ready(w) {
  if (!w?.drawing) return false;
  if (!w.ductMod?.()) { toast('There is no takeoff on this design\'s sheets', 'info', 3000); return false; }
  if (!w.sheet?.views.some((v) => v.type === 'plan')) { toast('This sheet has no duct plan: open a sheet with one', 'info', 3000); return false; }
  return true;
}

/** The lit outline of what a hit names (the sheet's own pointed-at blue). */
function hitMarkup(w, hit) {
  if (!hit?.target?.item || !hit.X) return '';
  const k = 1 / (96 * w.zoom);
  return itemMarkup(hit.target.item, hit.X, HOV, 1.8 * k, 0.1);
}

// ───────────────────────────── Spot Elevation ─────────────────────────────

/**
 * The duct under paper point q and the point on its center line there: { hit, an (an anchor, plandims.js), el (its
 * heights) } or null (an air device, a box or a unit is no duct to read).
 */
function spotAt(w, q) {
  const hit = w.ductAt(q);
  if (!hit || hit.target?.mid == null || !String(hit.key || '').startsWith('run:')) return null;
  const on = spotAnchorOn(w.app.takeoffWs?.job, w.ductShop()?.pieces || [], hit.key.slice(4), hit.p, hit.data?.bbox || null);
  return on ? { hit, an: on.an, el: on.el } : null;
}

/** Spot Elevation (see the header). */
export function spotTool(app) {
  const w = ws(app);
  if (!ready(w)) return;
  const P = (w.spotPrefs ||= { show: 'actual', leader: true, shoulder: true, orient: 'h' });
  let pick = null, hover = null, cursor = null;
  const spotOf = (s, at) => ({ kind: 'spot', p: s.hit.X.P(s.an.p), at, lines: spotLines({ show: P.show }, s.el), leader: P.leader, shoulder: P.leader && P.shoulder, orient: P.orient });
  const hintNow = () => w.hint(pick ? 'Spot Elevation: click where the words go (Esc: another duct)' : 'Spot Elevation: click a duct on the plan (Esc ends)');
  const dlg = new CommandDialog(app, {
    title: 'SPOT ELEVATION', icon: 'dw-spot', okLabel: 'Done',
    onOK: () => { w.endTool(); return true; },
    onCancel: () => w.endTool(),
  });
  const show = dlg.dropdown('show', 'Display Elevations', SPOT_SHOWS.map((s) => ({ value: s.id, label: s.label })), P.show);
  const lead = dlg.check('leader', 'Leader', P.leader);
  const sh = dlg.check('shoulder', 'Shoulder', P.shoulder);
  const orient = dlg.seg('orient', 'Text Orientation', [{ value: 'h', label: 'Horizontal' }, { value: 'v', label: 'Vertical' }], P.orient);
  dlg.info('Heights are from the finished floor. The actual (selected) elevation is the duct\'s center line where you click; it follows the duct when its height or size changes.');
  dlg.onChange(() => {
    P.show = show.value; P.leader = lead.value; P.shoulder = sh.value; P.orient = orient.value;
    dlg.show('shoulder', P.leader);
    w.renderOverlay();
    // (a box or the list keeps the keys: the sheet gets them back, so the Spacebar turns the words)
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'SELECT' || (ae.tagName === 'INPUT' && ae.type === 'checkbox'))) ae.blur();
  });
  dlg.show('shoulder', P.leader);
  /** A new spot on the sheet: at (paper) where its words go. */
  const make = async (s, at) => {
    const v = w.item(s.hit.view.id)?.obj || s.hit.view;
    const dm = spotRecord(v, s.an, at, P);
    await w.edit('Spot Elevation', (d, sheet) => { sheet.dims.push(dm); }, { recompute: false });
    toast(spotLines(dm, s.el).join('  '), 'ok', 1500);
  };
  const tool = {
    id: 'dw.spot', hint: '',
    move(q) { cursor = q; hover = pick ? null : spotAt(w, q); w.wrap.style.cursor = hover || pick ? 'crosshair' : ''; },
    down() {},
    async up(q) {
      if (!pick) {
        const s = spotAt(w, q);
        if (!s) { toast('Click a duct on a duct plan', 'info', 2000); return; }
        if (!P.leader) { const pq = s.hit.X.P(s.an.p); await make(s, [pq[0] + BARE_DX, pq[1]]); return; }
        pick = s;
        hintNow();
        return;
      }
      const s = pick;
      pick = null;
      await make(s, q);
      hintNow();
    },
    escape() { if (pick) { pick = null; hintNow(); return true; } return false; },
    // (the Spacebar turns the words)
    key(e) { if (e.key === ' ') { P.orient = P.orient === 'v' ? 'h' : 'v'; orient.value = P.orient; w.renderOverlay(); return true; } return false; },
    overlay() {
      if (pick && cursor) return hitMarkup(w, pick.hit) + w.dimMarkup(spotOf(pick, cursor));
      if (hover) { const pq = hover.hit.X.P(hover.an.p); return hitMarkup(w, hover.hit) + w.dimMarkup({ ...spotOf(hover, [pq[0] + BARE_DX, pq[1]]), leader: false, shoulder: false }); }
      return '';
    },
    cancel() { w.wrap.style.cursor = ''; dlg.close(true); },
  };
  w.clearHoverForTool?.();
  w.startTool(tool);
  hintNow();
}

/** A spot elevation's edit dialog (see the header). */
export async function editSpot(app, dm) {
  const w = ws(app);
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const show = h('select', { class: 'inp' }, SPOT_SHOWS.map((s) => h('option', { value: s.id }, s.label)));
  show.value = SPOT_SHOWS.some((s) => s.id === dm.show) ? dm.show : 'actual';
  const field = (v, ph) => h('input', { class: 'inp', value: v ?? '', placeholder: ph || '' });
  const upPre = field(dm.up?.pre, ''), upSuf = field(dm.up?.suf), loPre = field(dm.lo?.pre, ''), loSuf = field(dm.lo?.suf);
  const lead = h('input', { type: 'checkbox' }); lead.checked = dm.leader !== false;
  const shoulder = h('input', { type: 'checkbox' }); shoulder.checked = dm.shoulder !== false;
  const orient = h('select', { class: 'inp' }, h('option', { value: 'h' }, 'Horizontal'), h('option', { value: 'v' }, 'Vertical'));
  orient.value = dm.orient === 'v' ? 'v' : 'h';
  // the prefixes not set show the indicator they stand for
  const marks = () => {
    const s = show.value;
    upPre.placeholder = s === 'both' ? SPOT_INDICATORS.top : SPOT_INDICATORS[s];
    loPre.placeholder = SPOT_INDICATORS.bottom;
    loRows.forEach((r) => { r.hidden = s !== 'both'; });
  };
  const loRows = [row('Lower Value Prefix', loPre), row('Lower Value Suffix', loSuf)];
  show.onchange = marks;
  marks();
  let ok = false;
  await new Promise((resolve) => {
    modal({
      title: 'SPOT ELEVATION', width: 420,
      body: h('div', null,
        row('Display Elevations', show),
        row('Single/Upper Value Prefix', upPre), row('Single/Upper Value Suffix', upSuf), ...loRows,
        row('Leader', h('label', { class: 'chk' }, lead, h('span', null, ''))),
        row('Shoulder', h('label', { class: 'chk' }, shoulder, h('span', null, ''))),
        row('Text Orientation', orient),
        h('div', { class: 'dw-hint' }, 'A prefix left empty is the indicator (T=, B=, CL=). Heights are from the finished floor and follow the duct.')),
      buttons: [{ label: 'OK', primary: true, action: () => { ok = true; } }, { label: 'Cancel' }],
      onClose: () => resolve(),
    });
  });
  if (!ok) return;
  const part = (pre, suf) => {
    const o = {};
    if (pre.value !== '') o.pre = pre.value;
    if (suf.value !== '') o.suf = suf.value;
    return Object.keys(o).length ? o : null;
  };
  await w.edit('Edit spot elevation', () => {
    dm.show = show.value;
    const up = part(upPre, upSuf), lo = part(loPre, loSuf);
    if (up) dm.up = up; else delete dm.up;
    if (lo) dm.lo = lo; else delete dm.lo;
    dm.leader = lead.checked;
    dm.shoulder = lead.checked && shoulder.checked;
    dm.orient = orient.value;
  }, { recompute: false });
}

// ───────────────────────────── Tag ─────────────────────────────

/** What a hit on the plan tags: { thing: { piece } | { part }, ids: [{ id, cat }], placed: Set } or null. */
function tagOf(w, hit) {
  const shop = w.ductShop();
  if (!hit || !shop) return null;
  let thing = null;
  if (hit.target?.mid != null) {
    const piece = shopPieceAt(shop.pieces, hit.target.mid, hit.p);
    if (piece) thing = { piece };
  } else {
    const part = shop.parts.find((x) => x.key === hit.key);
    if (part) thing = { part };
  }
  if (!thing) return null;
  return { thing, ...tagInfo(shop, hit.data, repeatOf(w.drawing), thing) };
}

/** The side of what it names a tag's leader goes to: from its middle (a duct's: its center line) to the click. */
function sideOf(thing, p) {
  const q = thing.piece || thing.part;
  let c = q?.at || p;
  if (thing.piece && Array.isArray(q.a) && Array.isArray(q.b)) {
    const t = Math.max(0, Math.min(1, tAlong(p, [q.a, q.b])));
    c = [q.a[0] + (q.b[0] - q.a[0]) * t, q.a[1] + (q.b[1] - q.a[1]) * t];
  }
  const d = [p[0] - c[0], p[1] - c[1]];
  return Math.hypot(d[0], d[1]) > 1e-6 ? d : null;
}

/** The tag options both Tag and Tag All Not Tagged keep for the session: orientation, leader, its length. */
const tagPrefs = (w) => (w.tagPrefs ||= { orient: 'along', leader: false, lead: 0.5 });
const rotOf = rotOfOrient;

/** Tag (see the header). */
export function tagTool(app) {
  const w = ws(app);
  if (!ready(w)) return;
  const P = tagPrefs(w);
  let hover = null;
  const dlg = new CommandDialog(app, {
    title: 'TAG', icon: 'dw-tag', okLabel: 'Done',
    onOK: () => { w.endTool(); return true; },
    onCancel: () => w.endTool(),
  });
  const orient = dlg.seg('orient', 'Orientation', TAG_ORIENTS.map((o) => ({ value: o.id, label: o.label })), P.orient);
  const lead = dlg.check('leader', 'Leader', P.leader);
  const len = dlg.value('lead', 'Leader Length', { kind: 'length', expr: app.fmtLen ? app.fmtLen(P.lead) : '1/2"' });
  dlg.info('Click a piece, an air device, a box or a unit: its label comes back where it was deleted, or shows where the label style leaves it off. A leader\'s length is on the paper.');
  dlg.onChange(() => {
    P.orient = orient.value; P.leader = lead.value;
    if (len.valid() && len.value > 0) P.lead = len.value;
    dlg.show('lead', P.leader);
  });
  dlg.show('lead', P.leader);
  const tool = {
    id: 'dw.tag', hint: 'Tag: click a piece, an air device, a box or a unit (Esc ends)',
    move(q) { hover = w.ductAt(q); w.wrap.style.cursor = hover ? 'crosshair' : ''; },
    down() {},
    async up(q) {
      let hit = w.ductAt(q);
      // (a tag category is turned on before it tags: a plan whose labels are off gets them back first)
      if (hit && (w.item(hit.view.id)?.obj || hit.view).labels === false) {
        const pv = w.item(hit.view.id)?.obj || hit.view;
        await w.edit('Labels On', () => { delete pv.labels; });
        toast('This plan\'s labels were off: they are on now', 'info', 2500);
        hit = w.ductAt(q);
      }
      const tg = tagOf(w, hit);
      if (!tg) { toast('Click a piece, an air device, a box or a unit on a duct plan', 'info', 2200); return; }
      const todo = tg.ids.filter((x) => !tg.placed.has(x.id));
      if (!tg.ids.length) { toast('That has nothing to tag it with (no number on this sheet, no size of its own, no tag in the takeoff)', 'info', 3500); return; }
      if (!todo.length) { toast('That is tagged already: drag its label where you want it', 'info', 2500); return; }
      const side = P.leader ? sideOf(tg.thing, hit.p) : null;
      const rot = rotOf(P.orient);
      const v = w.item(hit.view.id)?.obj || hit.view;
      await w.edit('Tag', () => {
        applyTags(v, todo, { lead: P.leader ? P.lead : 0, side, rot });
      });
    },
    overlay() { return hover ? hitMarkup(w, hover) : ''; },
    cancel() { w.wrap.style.cursor = ''; dlg.close(true); },
  };
  w.clearHoverForTool?.();
  w.startTool(tool);
  w.hint(tool.hint);
}

/** The picks of the sheet's duct as Tag All's "selected objects": shop piece ids and part keys, or null. */
function pickedThings(w) {
  const mod = w.ductMod?.();
  const shop = w.ductShop();
  if (!mod?.picks?.length || !shop) return null;
  const T = w.ductTargets() || [];
  const only = new Set();
  for (const pk of mod.picks) {
    for (const t of T) {
      if (t.key !== pk.key) continue;
      // (a whole line picked: each of its pieces; a piece: the shop pieces of it)
      if (t.mid != null) { for (const sp of shop.pieces) if (sp.mid === t.mid && (!pk.ref?.kind || pk.ref.kind === t.ref?.kind)) only.add(sp.id); } else only.add(t.key);
    }
  }
  return only.size ? only : null;
}

/** Tag All Not Tagged (see the header). */
export async function tagAllCmd(app) {
  const w = ws(app);
  if (!ready(w)) return;
  const P = tagPrefs(w);
  const only = pickedThings(w);
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const radio = (name, value, label, on, disabled = false) => {
    const r = h('input', { type: 'radio', name, value });
    r.checked = on; r.disabled = disabled;
    return h('label', { class: 'chk' }, r, h('span', null, label));
  };
  const scope = [radio('dw-tagall', 'all', 'All objects in current view', !only), radio('dw-tagall', 'only', 'Only selected objects in current view', !!only, !only)];
  const cats = TAG_CATS.map((c) => { const b = h('input', { type: 'checkbox' }); b.checked = (P.cats || TAG_CATS.map((x) => x.id)).includes(c.id); return { c, b, el: h('label', { class: 'chk' }, b, h('span', null, c.label)) }; });
  const lead = h('input', { type: 'checkbox' }); lead.checked = P.leader;
  const len = h('input', { class: 'inp', value: app.fmtLen ? app.fmtLen(P.lead) : '1/2"' });
  const orient = h('select', { class: 'inp' }, TAG_ORIENTS.map((o) => h('option', { value: o.id }, o.label)));
  orient.value = P.orient;
  let ok = false;
  await new Promise((resolve) => {
    modal({
      title: 'TAG ALL NOT TAGGED', width: 460,
      body: h('div', null,
        h('div', { class: 'dw-chk-col' }, ...scope),
        h('div', { class: 'dw-hint' }, 'Categories'),
        h('div', { class: 'dw-chk-col' }, ...cats.map((x) => x.el)),
        row('Leader', h('label', { class: 'chk' }, lead, h('span', null, ''))),
        row('Leader Length', len),
        row('Tag Orientation', orient),
        h('div', { class: 'dw-hint' }, 'Labels deleted come back, and the ones the label style leaves off show. A leader\'s length is on the paper.')),
      buttons: [{ label: 'OK', primary: true, action: () => { ok = true; } }, { label: 'Cancel' }],
      onClose: () => resolve(),
    });
  });
  if (!ok) return;
  const want = cats.filter((x) => x.b.checked).map((x) => x.c.id);
  if (!want.length) { toast('Pick a category to tag', 'info', 2000); return; }
  let leadIn = P.lead;
  try { leadIn = app.doc?.evalExpr ? app.doc.evalExpr(len.value || '0', 'length') : parseFloat(len.value); } catch { leadIn = NaN; }
  if (lead.checked && !(leadIn > 0)) { toast('The leader length must be a length, like 1/2"', 'warn', 2500); return; }
  P.leader = lead.checked; if (leadIn > 0) P.lead = leadIn; P.orient = orient.value; P.cats = want;
  const useOnly = scope[1].querySelector('input').checked ? only : null;
  // (a tag category is turned on before it tags: the plans whose labels are off get them back first, a step of its own)
  const off = w.sheet.views.filter((v) => v.type === 'plan' && v.labels === false);
  if (off.length) {
    await w.edit('Labels On', () => { for (const v of off) delete v.labels; });
    toast(`The labels were off on ${off.length === 1 ? 'a plan' : `${off.length} plans`}: they are on now`, 'info', 3000);
  }
  const rot = rotOf(P.orient);
  const plan = tagAllPlan({ views: w.sheet.views, viewData: w.viewData, shop: w.ductShop(), repeat: repeatOf(w.drawing), cats: want, only: useOnly });
  const n = plan.reduce((s, x) => s + x.list.length, 0);
  if (!n) { toast('Everything on this sheet\'s duct plans is tagged', 'ok', 2500); return; }
  await w.edit('Tag All Not Tagged', () => {
    applyTagAll(plan, { lead: P.leader ? P.lead : 0, rot });
  });
  toast(`${n} tag${n === 1 ? '' : 's'}`, 'ok', 2000);
}

export { f4 as _f4 };
