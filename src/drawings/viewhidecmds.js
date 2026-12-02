// (0.118.0) Bodies hidden in one drawing view, the GUI side (the data and its rules: viewhide.js): Edit View's Bodies
// list (a check box per body: ticked = shown in this view) and the view's right-click Hide in This View / Show All in
// View. Every change is one undo step and draws the view again.
import { h } from '../ui/dom.js';
import { viewAllBodies } from './views.js';
import { hiddenOf, isHidden, setHidden, hideIn, showAllIn, followsParent, annotBodies } from './viewhide.js';
import { bodyAt } from './commands.js';

/** The kinds of view that draw model bodies (and so can hide some). */
export const HIDES_BODIES = new Set(['base', 'projected', 'section', 'aux']);

/** A body's name as the browser shows it. */
export const bodyName = (app, id) => app.doc.bodyState(id)?.name || app.vp.bodies.get(id)?.name || String(id);

/** How many dimensions, symbols, marks and balloons of a view (and its detail views) hang on a body. */
export function annotsOn(sheet, view, id) {
  const views = new Set([view.id, ...(sheet.views || []).filter((x) => x.type === 'detail' && x.parent === view.id).map((x) => x.id)]);
  let n = 0;
  for (const dm of sheet.dims || []) if (views.has(dm.view) && isHidden(annotBodies(dm), id)) n++;
  for (const m of sheet.marks || []) if (views.has(m.view) && isHidden(annotBodies(m), id)) n++;
  for (const b of sheet.balloons || []) if (views.has(b.view) && b.body != null && isHidden([b.body], id)) n++;
  return n;
}

const annotWords = (n) => `${n} annotation${n === 1 ? '' : 's'} kept, not drawn`;

/**
 * Edit View's Bodies rows: { rows, apply } (apply inside the dialog's undo step). A detail view shows what its parent
 * shows (a line saying so); a duct plan, flat pattern or the like has none.
 */
export function bodyRows(app, dw, sh, v) {
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  if (v.type === 'detail') return { rows: [row('Bodies', h('span', { class: 'dw-sub' }, 'As its parent view shows them'))], apply: () => {} };
  if (!HIDES_BODIES.has(v.type)) return { rows: [], apply: () => {} };
  const ids = [...viewAllBodies(app, dw, v, sh)];
  const was = hiddenOf(sh, v);
  // bodies hidden in DESIGN are in no view: listed greyed so the list says where they went
  const own = v.bodies || sh.bodies || dw.bodies;
  const off = own?.length ? [] : [...app.vp.bodies.values()].filter((b) => b.visible === false).map((b) => b.id);
  const sum = h('span', { class: 'dw-sub' });
  const boxes = [];
  const pick = h('div', { class: 'cfg-picklist' });
  const say = () => {
    const n = boxes.filter((b) => b.cb.checked).length;
    sum.textContent = `${n} of ${boxes.length} shown${followsParent(sh, v) && !changed() ? ' (as the parent view)' : ''}`;
    for (const b of boxes) { const k = annotsOn(sh, v, b.id); b.note.textContent = !b.cb.checked && k ? annotWords(k) : ''; }
  };
  const changed = () => boxes.some((b) => b.cb.checked === isHidden(was, b.id));
  for (const id of ids) {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = !isHidden(was, id);
    cb.onchange = say;
    const note = h('span', { class: 'cfg-kind' });
    boxes.push({ id, cb, note });
    pick.append(h('label', { class: 'chk-row cfg-pick', title: bodyName(app, id) }, cb, h('span', null, bodyName(app, id)), note));
  }
  for (const id of off) {
    const cb = h('input', { type: 'checkbox', disabled: true });
    pick.append(h('label', { class: 'chk-row cfg-pick', title: `${bodyName(app, id)} is hidden in DESIGN: show it there first` }, cb, h('span', null, bodyName(app, id)), h('span', { class: 'cfg-kind' }, 'hidden in DESIGN')));
  }
  say();
  const rows = [row('Bodies', sum)];
  if (ids.length || off.length) rows.push(pick);
  return {
    rows,
    apply: () => {
      if (!changed()) return;
      // the bodies hidden here that the list does not offer (deleted, or rolled back in the timeline) stay hidden
      const keep = was.filter((x) => !ids.some((id) => isHidden([x], id)));
      setHidden(sh, v, [...keep, ...boxes.filter((b) => !b.cb.checked).map((b) => b.id)]);
    },
  };
}

/**
 * The right-click items of a model view on the sheet: Hide in This View (the body under the pointer, q: paper point)
 * and Show All in View (when it hides any). w: the drawing workspace.
 */
export function hideMenuItems(w, v, q) {
  const sh = w.sheet;
  if (!v || !sh || !HIDES_BODIES.has(v.type)) return [];
  const items = [];
  const hit = q ? bodyAt(w, q) : null;
  if (hit && hit.view.id === v.id) {
    const name = bodyName(w.app, hit.body);
    items.push({ label: 'Hide in This View', icon: 'eye-off', tooltip: `Hide ${name} in this view only`, action: () => hideBody(w, v, hit.body) });
  }
  if (hiddenOf(sh, v).length) items.push({ label: 'Show All in View', icon: 'eye', action: () => showAll(w, v) });
  return items;
}

/** Hides a body in a view (one undo step). */
export async function hideBody(w, v, id) {
  await w.edit('Hide in this view', (dw, sh) => { hideIn(sh, v, [id]); });
}

/** Shows every body a view hides (one undo step). */
export async function showAll(w, v) {
  await w.edit('Show all in view', (dw, sh) => { showAllIn(sh, v); });
}

/** For the browser's view row: " (n hidden)" when the view hides bodies of its own. */
export const hiddenTag = (sh, v) => {
  const n = HIDES_BODIES.has(v.type) ? hiddenOf(sh, v).length : 0;
  return n ? ` (${n} hidden)` : '';
};
