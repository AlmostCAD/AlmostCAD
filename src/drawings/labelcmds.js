// The duct labels' commands (0.65.0, the second update of the shop drawing round): Renumber Pieces, Label Style, Show
// Hidden Labels, and a label's own Edit (its piece's number, or its words), Rotate 90° and Reset Label. The labels
// themselves are placed by ductlabels.js each time the plan is drawn; what a person does to one is kept on its view
// (view.plabels { [labelId]: { at, rot, text, base, hide } }) and the pieces' numbers on their sheet (sheet.pieceNos).
import { h, modal, toast } from '../ui/dom.js';
import { LABEL_STYLE, labelText, retypedLabel } from './ductlabels.js';
import { sheetBoxes } from './shoppieces.js';
import { showHiddenLabels } from './shopdrawing.js';
import { renumber, numberTaken, setPieceNumber } from './sheetops.js';
import { turnOverride, resetOverride, leaderOverride, endOverride, unbendOverride, textOverride, putOverride } from './annotops.js';

const ws = (app) => app.drawingWs;
const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
const chk = (cb, label) => h('label', { class: 'chk-row' }, cb, h('span', null, label));
const box = (on) => { const cb = h('input', { type: 'checkbox' }); cb.checked = !!on; return cb; };
const hint = (t) => h('div', { class: 'sl-hint' }, t);

/** The takeoff's pieces as the drawing numbers them (null without a takeoff). */
const shopNow = (app) => ws(app)?.engine?.shopOfTakeoff?.() || null;

/** Renumber Pieces: 1, 2, 3... in air-flow order again, on this sheet or every sheet. */
export async function renumberCmd(app) {
  const w = ws(app), dw = w?.drawing;
  if (!dw) return;
  const shop = shopNow(app);
  if (!shop) { toast('The design has no takeoff to number: open one in TAKEOFF', 'info'); return; }
  const withPlans = sheetBoxes(dw).filter((s) => s.boxes.length);
  if (!withPlans.length) { toast('No sheet of this drawing has a duct plan with labels', 'info'); return; }
  const scope = h('select', { class: 'inp' }, h('option', { value: 'sheet' }, `This sheet (${w.sheet?.name || ''})`), h('option', { value: 'all' }, `Every sheet (${withPlans.length})`));
  if (!withPlans.some((s) => s.id === w.sheet?.id)) scope.value = 'all';
  modal({
    title: 'RENUMBER PIECES', width: 460,
    body: h('div', null,
      row('Pieces on', scope),
      hint('Every piece numbered again from 1 in the order the air goes: each main from where its air comes, then its branches in the order they leave it. Numbers start again at 1 on each sheet.'),
      hint('Pieces already sent to AlmostCAM keep their old numbers there until the takeoff is sent again.')),
    buttons: [{
      label: 'OK', primary: true,
      action: () => w.edit('Renumber pieces', (d, s) => { renumber(d, s, shop.pieces, { all: scope.value === 'all' }); }),
    }, { label: 'Cancel' }],
  });
}

const SIZES = [[1 / 16, '1/16"'], [3 / 32, '3/32"'], [1 / 8, '1/8"'], [5 / 32, '5/32"'], [3 / 16, '3/16"']];
const SHOWS = [
  ['numbers', 'Piece numbers'], ['lengths', 'Lengths (inside the duct)'], ['sizes', 'Sizes'], ['heights', 'T= / B= heights'],
  ['fittings', 'Fittings: TU / TD, FT / CL, 4"R, HEAD, VD / FD'], ['devices', 'Air devices: type, neck, CFM'], ['tags', 'VAV box and unit tags'],
];

/** Label Style: how tall the labels are lettered and which show (the drawing's style; Save as Drawing Template keeps it). */
export async function labelStyleCmd(app) {
  const w = ws(app), dw = w?.drawing;
  if (!dw) return;
  const cur = { ...LABEL_STYLE, ...(dw.style?.labels || {}) };
  const size = h('select', { class: 'inp' }, SIZES.map(([v, t]) => h('option', { value: String(v) }, t)));
  size.value = String(SIZES.reduce((b, s) => (Math.abs(s[0] - cur.text) < Math.abs(b[0] - cur.text) ? s : b))[0]);
  const boxes = Object.fromEntries(SHOWS.map(([k]) => [k, box(cur[k] !== false)]));
  const repeat = h('input', { class: 'inp', type: 'number', min: 10, max: 500, step: 5, value: String(Math.round((cur.repeat || LABEL_STYLE.repeat) / 12)) });
  const inside = box(cur.inside !== false);
  modal({
    title: 'LABEL STYLE', width: 480,
    body: h('div', null,
      row('Letter height', size),
      row('Show', h('div', { class: 'dw-shop-groups' }, SHOWS.map(([k, t]) => h('span', null, chk(boxes[k], t))))),
      row('Piece numbers', chk(inside, 'Inside the duct, beside the length, where they fit')),
      row('Size again every', h('div', { class: 'dw-inline' }, repeat, h('span', { class: 'dw-sub' }, 'feet of duct'))),
      hint('For every duct plan of this drawing. Save as Drawing Template keeps it for the next shop drawing.')),
    buttons: [{
      label: 'OK', primary: true,
      action: () => w.edit('Label style', (d) => {
        const ft = Number(repeat.value);
        const labels = { text: Number(size.value) || LABEL_STYLE.text, repeat: (Number.isFinite(ft) && ft >= 10 ? ft : LABEL_STYLE.repeat / 12) * 12, inside: inside.checked };
        for (const [k] of SHOWS) labels[k] = boxes[k].checked;
        d.style = { ...(d.style || {}), labels };
      }),
    }, { label: 'Cancel' }],
  });
}

/** Show Hidden Labels: every label a person hid on a duct plan (args.view, else every duct plan of the sheet). */
export async function showLabelsCmd(app, args) {
  const w = ws(app), sh = w?.sheet;
  if (!sh) return;
  const views = sh.views.filter((v) => v.type === 'plan' && (!args?.view || v.id === args.view));
  const n = views.reduce((k, v) => k + Object.values(v.plabels || {}).filter((o) => o?.hide).length, 0);
  if (!n) { toast('No label is hidden on this sheet', 'info'); return; }
  await w.edit('Show hidden labels', () => { for (const v of views) showHiddenLabels(v); });
  toast(`${n} label${n === 1 ? '' : 's'} shown again`, 'ok', 1800);
}

/** The length a retyped length asks of its straight (an inch count alone is inches), or null. */
const lengthOf = (app) => (t) => app.doc.evalExpr(t, 'length');

/**
 * A label's Edit: a number's piece number on this sheet (and, beside it inside the duct, its straight's length), else
 * its words (stale when the takeoff changes under them). (0.69.0) A size, T= / B= or length retyped changes the duct
 * itself - the takeoff, one undo step (ductsheet.js ductFromLabel); other words stay as typed.
 */
export async function editLabel(app, it) {
  const w = ws(app), L = it.label, v = it.obj;
  const live = !!w.ductMod?.() && !!w.labelPiece?.(L);
  if (L.kind === 'num' && L.piece) {
    const cur = L.circle?.text || '';
    const inp = h('input', { class: 'inp', value: cur });
    // (0.69.0) the length beside it inside the duct: retyped, the straight changes
    const curLen = live && w.labelPiece(L)?.sp?.kind === 'straight' && L.lines?.length === 1 && retypedLabel({ kind: 'len', lines: [] }, L.lines[0], { len: lengthOf(app) }) ? L.lines[0] : null;
    const lenInp = curLen != null ? h('input', { class: 'inp', value: curLen }) : null;
    let out = null, outLen = null;
    await new Promise((resolve) => modal({
      title: 'PIECE NUMBER', width: 420,
      body: h('div', null, row('Number', inp), lenInp ? row('Length', lenInp) : null,
        hint('The number the sheet, the shop and AlmostCAM know this piece by. Renumber Pieces numbers the sheet in order again.'),
        lenInp ? hint('A new length changes the straight in the takeoff (one made in one piece): the duct after it moves along.') : null),
      buttons: [{ label: 'OK', primary: true, action: () => { out = inp.value.trim(); outLen = lenInp ? lenInp.value.trim() : null; } }, { label: 'Cancel' }],
      onClose: () => resolve(),
    }));
    if (outLen && outLen !== curLen) {
      const ask = retypedLabel({ kind: 'len', lines: [curLen] }, outLen, { len: lengthOf(app) });
      if (!ask) toast(`"${outLen}" is not a length`, 'error', 3000);
      else if (ask.changed) w.ductFromLabel(it, ask);
    }
    if (!out || out === cur) return;
    const nos = w.viewData?.get(v.id)?.numbers || {};
    const taken = numberTaken(nos, L.piece, out);
    if (taken) toast(`Piece ${out} is already on this sheet: both now say ${out}`, 'info', 3500);
    await w.edit('Piece number', (d, s) => { setPieceNumber(s, nos, L.piece, out); });
    return;
  }
  const o = v.plabels?.[it.labelId] || {};
  const base = typeof o.base === 'string' ? o.base : (L.lines || []).join('\n');
  const ta = h('textarea', { class: 'inp', rows: Math.max(1, (L.lines || []).length), value: (L.lines || []).join('\n') });
  ta.value = (L.lines || []).join('\n');
  let out = null;
  // (0.69.0) a size, T= / B= or a straight's length changes the duct itself
  const sizes = live && L.kind === 'size', lens = live && L.kind === 'len';
  const changes = sizes ? 'Type a new size, T= or B= and the duct itself changes in the takeoff (the run\'s stretch it names), one undo step. '
    : lens ? 'Type a new length and the straight changes in the takeoff (one made in one piece; the duct after it moves along). ' : '';
  await new Promise((resolve) => modal({
    title: 'LABEL', width: 420,
    body: h('div', null, row('Says', ta), hint(`The takeoff says: ${base.split('\n').join(' / ') || '(nothing)'}. ${changes}${changes ? 'Other words stay' : 'Typed words stay'} until you reset the label; when the takeoff changes what it says, the label turns orange on the screen.`)),
    buttons: [
      { label: 'OK', primary: true, action: () => { out = { text: ta.value.replace(/\s+$/, '') }; } },
      { label: 'Reset to the Takeoff\'s', action: () => { out = { reset: true }; } },
      { label: 'Cancel' },
    ],
    onClose: () => resolve(),
  }));
  if (!out) return;
  if (!out.reset && (sizes || lens)) {
    let ask = null;
    try { ask = retypedLabel(L, out.text, { len: lengthOf(app) }); } catch { ask = null; }
    if (ask?.changed) { w.ductFromLabel(it, ask); return; }
    // the takeoff's own values typed again: the label says the takeoff's words (any typed words go)
    if (ask && !v.plabels?.[it.labelId]?.text) return;
    if (ask) out = { reset: true };
  }
  await w.edit(out.reset ? 'Reset label' : 'Edit label', () => {
    putOverride(v, it.labelId, textOverride(v.plabels?.[it.labelId], L, out.text, !!out.reset));
  });
}

/** Rotate 90°: a label turned a quarter more, reading from the left or from below. */
export async function rotateLabel(app, it) {
  const w = ws(app), v = it.obj;
  await w.edit('Rotate label', () => { putOverride(v, it.labelId, turnOverride(v.plabels?.[it.labelId], it.label)); });
}

/** Reset Label: back where AlmostCAD places it, turned and worded as the takeoff says. */
export async function resetLabel(app, it) {
  const w = ws(app), v = it.obj;
  if (!v.plabels?.[it.labelId]) return;
  await w.edit('Reset label', () => { putOverride(v, it.labelId, resetOverride()); });
}

export { labelText };

// ── (0.79.0, update D3) a label's leader: on, off or as AlmostCAD places it; its end free or attached; its bend ──

/** The duct labels picked (or the one asked for): [{ id, it }]. */
function pickedLabels(w, id) {
  const ids = id ? [id] : [...w.sel];
  return ids.map((i) => ({ id: i, it: w.item(i) })).filter((x) => x.it?.kind === 'plabel');
}
/** Change each picked label's override (fn(o, it) -> the new one), in one undo step. */
async function eachLabel(app, label, id, fn) {
  const w = ws(app);
  const list = pickedLabels(w, id);
  if (!list.length) { toast('Pick a duct label first', 'info', 2000); return false; }
  await w.edit(label, () => {
    for (const { it } of list) {
      const v = it.obj;
      const pls = (v.plabels ||= {});
      const o = fn({ ...(pls[it.labelId] || {}) }, it);
      if (o && Object.keys(o).length) pls[it.labelId] = o; else delete pls[it.labelId];
    }
  });
  return true;
}

/** Leader On / Leader Off / Leader Auto: always, never, or when the label sits away (as placed). */
export function setLabelLeader(app, mode, id) {
  return eachLabel(app, mode === 'on' ? 'Leader On' : mode === 'off' ? 'Leader Off' : 'Leader Auto', id, (o) => {
    return leaderOverride(o, mode);
  });
}

/** Free End / Attached End: a free end stays where the leader ends now; attached goes back on what the label names. */
export function setLabelEnd(app, free, id) {
  if (free) {
    const list = pickedLabels(ws(app), id);
    if (list.length && !list.some(({ it }) => it.label?.leader)) { toast('It has no leader to free: Leader On first', 'info', 2500); return false; }
  }
  return eachLabel(app, free ? 'Free End' : 'Attached End', id, (o, it) => endOverride(o, free, it.label));
}

/** Remove Bend: the leader straight again. */
export function clearLabelBend(app, id) {
  return eachLabel(app, 'Remove Bend', id, (o) => unbendOverride(o));
}
