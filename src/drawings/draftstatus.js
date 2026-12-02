// The DRAWING workspace's drafting aids (0.73.0, update B4): the status bar on the sheet - GRID (F7), SNAP (F9),
// ORTHO (F8), POLAR (F10), OSNAP (F3), OTRACK (F11), DYN (F12) - as toggles at the bottom right of the sheet, the
// Drafting Settings window (which object snaps run, the polar angle, the grid's spacing), the grid drawn on the paper and
// the dynamic input box at the pointer. What is set is kept in Preferences (prefs.drafting).
//
//   draftPrefs(app): { modes, snaps, polarInc, grid } as set (defaults filled in); setMode(app, id, on?) turns one on or
//   off (ORTHO and POLAR put each other off); modeKey(app, e) the F keys (true when one was taken);
//   buildStatus(w) / renderStatus(w) the toggles; draftingSettings(app) the window; gridMarkup(w) the grid (overlay);
//   showDyn(w, info) / hideDyn(w) the box at the pointer.
import { h, iconEl, toast, tooltip, modal } from '../ui/dom.js';
import { MODES, MODE_KEYS, POLAR_INCS, defaultModes } from './draftinput.js';
import { SNAP_KINDS, SNAP_IDS, defaultSnaps } from './draftsnap.js';

const PPI = 96;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const GRID_DEFAULT = 0.25;

/** The drafting aids as set (Preferences), every gap filled with its default. */
export function draftPrefs(app) {
  const p = app.prefs || (app.prefs = {});
  const d = p.drafting && typeof p.drafting === 'object' ? p.drafting : (p.drafting = {});
  const m = defaultModes();
  if (d.modes && typeof d.modes === 'object') for (const k of Object.keys(m)) if (typeof d.modes[k] === 'boolean') m[k] = d.modes[k];
  d.modes = m;
  const s = defaultSnaps();
  if (d.snaps && typeof d.snaps === 'object') for (const k of SNAP_IDS) if (typeof d.snaps[k] === 'boolean') s[k] = d.snaps[k];
  d.snaps = s;
  if (!POLAR_INCS.includes(d.polarInc)) d.polarInc = 45;
  if (!(Number(d.grid) > 0.001 && Number(d.grid) < 100)) d.grid = GRID_DEFAULT;
  return d;
}

const save = (app) => { try { app.savePrefs?.(); } catch { /* not kept: still on for now */ } };

/** Turn mode `id` on or off (`on` undefined: the other way); ORTHO and POLAR put each other off. */
export function setMode(app, id, on) {
  const d = draftPrefs(app);
  if (!(id in d.modes)) return false;
  const v = on === undefined ? !d.modes[id] : !!on;
  d.modes[id] = v;
  if (v && id === 'ortho') d.modes.polar = false;
  if (v && id === 'polar') d.modes.ortho = false;
  save(app);
  const w = app.drawingWs;
  if (w) {
    renderStatus(w);
    w.tool?.modesChanged?.();
    w.renderOverlay();
  }
  const M = MODES.find((x) => x.id === id);
  const word = id === 'polar' ? `Polar tracking ${v ? `on (every ${d.polarInc}°)` : 'off'}` : `${M.label} ${v ? 'on' : 'off'}`;
  toast(`${word} (${M.key})`, 'info', 1400);
  return true;
}

/** The F keys of the modes (F3, F7 - F12) on the sheet: true when one was taken. */
export function modeKey(app, e) {
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  const id = MODE_KEYS[e.key];
  if (!id) return false;
  e.preventDefault?.();
  return setMode(app, id);
}

// ------------------------------------------------------------------------------------------ the toggles

/** The toggles at the bottom right of the sheet (built once, with the workspace). */
export function buildStatus(w) {
  const el = h('div', { id: 'dw-status' });
  w.statusBtns = new Map();
  for (const M of MODES) {
    const b = h('button', { class: 'ds-btn', 'data-mode': M.id, onclick: () => setMode(w.app, M.id) }, M.label);
    tooltip(b, { title: M.label, key: M.key, desc: M.tip });
    w.statusBtns.set(M.id, b);
    el.append(b);
  }
  const gear = h('button', { class: 'nb-btn ds-gear', onclick: () => draftingSettings(w.app) }, iconEl('gear'));
  tooltip(gear, { title: 'Drafting Settings', desc: 'Which object snaps run, the polar tracking angle and the grid\'s spacing.' });
  el.append(gear);
  w.statusEl = el;
  w.wrap.append(el);
  renderStatus(w);
  return el;
}

/** The toggles lit as the modes are; POLAR says its angle. */
export function renderStatus(w) {
  if (!w.statusBtns) return;
  const d = draftPrefs(w.app);
  for (const [id, b] of w.statusBtns) {
    b.classList.toggle('on', !!d.modes[id]);
    if (id === 'polar') b.textContent = d.modes.polar ? `POLAR ${d.polarInc}°` : 'POLAR';
  }
}

// ------------------------------------------------------------------------------------------ the settings

/** The Drafting Settings window: the object snaps that run, the polar angle, the grid's spacing (paper inches). */
export function draftingSettings(app) {
  const d = draftPrefs(app);
  const boxes = new Map();
  const snapRows = SNAP_KINDS.map((k) => {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = d.snaps[k.id] !== false;
    boxes.set(k.id, cb);
    return h('label', { class: 'chk ds-snap' }, cb, h('span', null, k.label + (k.key ? `  (${k.key})` : '')));
  });
  const all = (v) => { for (const cb of boxes.values()) cb.checked = v; };
  const polar = h('select', { class: 'inp' }, POLAR_INCS.map((a) => h('option', { value: String(a) }, `${a}°`)));
  polar.value = String(d.polarInc);
  const grid = h('input', { class: 'inp', value: app.fmtLen ? app.fmtLen(d.grid) : String(d.grid), spellcheck: 'false' });
  const osnap = h('input', { type: 'checkbox' }); osnap.checked = d.modes.osnap;
  const body = h('div', { class: 'ds-settings' },
    h('div', { class: 'ds-head' }, 'OBJECT SNAPS'),
    h('label', { class: 'chk' }, osnap, h('span', null, 'Object snaps on (F3)')),
    h('div', { class: 'ds-snaps' }, snapRows),
    h('div', { class: 'ds-row' }, h('button', { class: 'btn small', onclick: () => all(true) }, 'Select All'), h('button', { class: 'btn small', onclick: () => all(false) }, 'Clear All')),
    h('div', { class: 'ds-note' }, 'In a tool, type S and a letter to snap the next click to one thing only: SE endpoint, SM midpoint, SI intersection, SC center, SP perpendicular, ST tangent, SN nearest, SQ quadrant, SX points. SO: no snap for the next click; SS: back to all of them. Tab steps through the snaps under the pointer.'),
    h('div', { class: 'ds-head' }, 'POLAR TRACKING'),
    h('div', { class: 'drow' }, h('label', null, 'Increment Angle'), polar),
    h('div', { class: 'ds-head' }, 'GRID'),
    h('div', { class: 'drow' }, h('label', null, 'Spacing'), grid),
    h('div', { class: 'ds-note' }, 'On the paper: 1/4" is a foot on a 1/4" = 1\'-0" plan.'));
  modal({
    title: 'DRAFTING SETTINGS', width: 440, body,
    buttons: [{ label: 'OK', primary: true, action: () => {
      let g = d.grid;
      try { const v = app.doc.evalExpr(grid.value || '0', 'length'); if (v > 0.001 && v < 100) g = v; } catch { /* kept */ }
      for (const [id, cb] of boxes) d.snaps[id] = cb.checked;
      d.modes.osnap = osnap.checked;
      d.polarInc = Number(polar.value) || 45;
      d.grid = g;
      save(app);
      const w = app.drawingWs;
      if (w) { renderStatus(w); w.tool?.modesChanged?.(); w.renderOverlay(); }
    } }, { label: 'Cancel' }],
  });
}

// ------------------------------------------------------------------------------------------ the grid

/**
 * The grid on the paper (overlay markup): dots every `grid` inches over the sheet, every second, fourth ... one when
 * they would sit closer than 7 pixels, a darker dot every fifth.
 */
export function gridMarkup(w) {
  const d = draftPrefs(w.app);
  const dw = w.drawing;
  if (!d.modes.grid || !dw) return '';
  let step = d.grid;
  const px = PPI * w.zoom;
  while (step * px < 7) step *= 2;
  const k = 1 / px, r = 1.1 * k, big = step * 5;
  return `<defs><pattern id="dw-grid" width="${f4(step)}" height="${f4(step)}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="${f4(r)}" fill="#8a96a3" fill-opacity=".55"/></pattern>`
    + `<pattern id="dw-grid5" width="${f4(big)}" height="${f4(big)}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="${f4(r * 1.5)}" fill="#5f6b78" fill-opacity=".7"/></pattern></defs>`
    + `<rect x="0" y="0" width="${f4(dw.w)}" height="${f4(dw.h)}" fill="url(#dw-grid)" pointer-events="none"/>`
    + `<rect x="0" y="0" width="${f4(dw.w)}" height="${f4(dw.h)}" fill="url(#dw-grid5)" pointer-events="none"/>`;
}

// ------------------------------------------------------------------------------------------ the box at the pointer

/** Dynamic input: the box beside the pointer (paper point q) - what is typed, else the length and angle (info.parts; info.at = a paper point for each part: the cue's dimension and arc). */
export function showDyn(w, q, info) {
  if (!draftPrefs(w.app).modes.dyn || !q || !info) { hideDyn(w); return; }
  if (!w.dynEl) { w.dynEl = h('div', { id: 'dw-dyn' }); w.wrap.append(w.dynEl); }
  const el = w.dynEl;
  // (0.108.0) the length and the angle on the dimension and the arc of the cue: one box each, centred on its spot
  const split = !info.typed && Array.isArray(info.at) && info.at.length === info.parts.length && info.at.every(Boolean);
  el.classList.toggle('split', split);
  el.replaceChildren(...(info.typed
    ? [h('span', { class: 'dd-typed' }, info.typed), h('span', { class: 'dd-hint' }, 'Enter')]
    : info.parts.map((p, i) => h('span', { class: i ? 'dd-part' : 'dd-part first' }, p))));
  const r = w.wrap.getBoundingClientRect(), c = w.toClient(q);
  if (split) {
    el.style.left = '0px'; el.style.top = '0px';
    [...el.children].forEach((sp, i) => { const t = w.toClient(info.at[i]); sp.style.left = `${Math.round(t.x - r.left)}px`; sp.style.top = `${Math.round(t.y - r.top)}px`; });
    el.style.display = '';
    return;
  }
  [...el.children].forEach((sp) => { sp.style.left = ''; sp.style.top = ''; });
  el.style.left = `${Math.round(c.x - r.left + 18)}px`;
  el.style.top = `${Math.round(c.y - r.top + 20)}px`;
  el.style.display = '';
}

export function hideDyn(w) { if (w.dynEl) w.dynEl.style.display = 'none'; }
