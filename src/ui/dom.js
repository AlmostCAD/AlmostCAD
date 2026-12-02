// DOM helpers shared by the UI: element builder, icons, menus, tooltips, toasts, modals.
import { icon } from './icons.js';
import { frameWindow, moveWindow } from './winframe.js';

/** h('div', {class:'x', onclick, style:{...}, dataset:{...}}, ...children) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** <span class="ico-wrap"> with the named SVG icon inside. */
export function iconEl(name, cls = '') {
  const s = document.createElement('span');
  s.className = `ico-wrap ${cls}`.trim();
  s.innerHTML = icon(name);
  return s;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- menus
let openMenus = [];
let menuCloseHook = null;

/** Close every open menu (and submenus). */
export function closeMenus() {
  for (const m of openMenus) m.remove();
  openMenus = [];
  document.removeEventListener('pointerdown', onDocDown, true);
  document.removeEventListener('keydown', onMenuKey, true);
  const hook = menuCloseHook; menuCloseHook = null;
  hook?.();
}
function onDocDown(e) {
  if (openMenus.some((m) => m.contains(e.target))) return;
  closeMenus();
}
function onMenuKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeMenus(); }
}
export const menuOpen = () => openMenus.length > 0;

/**
 * Show a menu. items: {label, icon, key, disabled, checked, action(), submenu:[...]} | {sep:true} | {head:'TITLE'}
 * checked may be a function (asked again after a `keep` row's click); keep: a click acts and the menu stays open with
 * its ticks brought up to date (a check list, like Selection Filters).
 * opts: {x, y} or {anchor: element, align: 'left'|'right'}, onClose
 */
export function showMenu(items, opts = {}, level = 0) {
  if (level === 0) closeMenus();
  const menu = h('div', { class: 'menu', role: 'menu' });
  const isChecked = (it) => (typeof it.checked === 'function' ? !!it.checked() : !!it.checked);
  const ticks = [];
  // a menu with check rows gives every row the check's room: icons and labels line up down the menu
  const checkRoom = items.some((it) => it && !it.sep && !it.head && it.checked !== undefined);
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { menu.append(h('div', { class: 'menu-sep' })); continue; }
    if (it.head) { menu.append(h('div', { class: 'menu-head' }, it.head)); continue; }
    const row = h('div', { class: `menu-item${isChecked(it) ? ' checked' : ''}`, role: it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem', 'aria-disabled': it.disabled ? 'true' : null });
    if (it.checked !== undefined) { row.append(iconEl('check', 'mi-check')); row.setAttribute('aria-checked', String(isChecked(it))); ticks.push([row, it]); }
    else if (checkRoom) row.append(iconEl('check', 'mi-check'));
    row.append(it.icon ? iconEl(it.icon, 'mi-ico') : h('span', { class: 'mi-ico' }));
    row.append(h('span', { class: 'mi-label' }, it.label));
    if (it.key) row.append(h('span', { class: 'mi-key' }, it.key));
    if (it.submenu) row.append(iconEl('chevron-right', 'mi-sub'));
    if (it.tooltip) row.title = it.tooltip;
    let subTimer = null;
    row.addEventListener('pointerenter', () => {
      // close deeper menus than this level
      while (openMenus.length > level + 1) openMenus.pop().remove();
      for (const r of menu.querySelectorAll('.menu-item.hot')) r.classList.remove('hot');
      if (it.submenu) {
        row.classList.add('hot');
        clearTimeout(subTimer);
        subTimer = setTimeout(async () => {
          const rb = row.getBoundingClientRect();
          const items = await Promise.resolve(typeof it.submenu === 'function' ? it.submenu() : it.submenu);
          if (!row.isConnected) return;
          showMenu(items, { x: rb.right - 2, y: rb.top - 4, flipX: rb.left }, level + 1);
        }, 120);
      }
    });
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      if (it.disabled) return;
      if (it.submenu) return;
      if (!it.keep) closeMenus();
      try { it.action?.(); } catch (err) { console.error(err); toast(String(err.message || err), 'error'); }
      // a check list stays open: every tick in it shows the setting now
      if (it.keep) for (const [r, x] of ticks) { const on = isChecked(x); r.classList.toggle('checked', on); r.setAttribute('aria-checked', String(on)); }
    });
    menu.append(row);
  }
  document.body.append(menu);
  // position
  const r = menu.getBoundingClientRect();
  let x = opts.x ?? 0, y = opts.y ?? 0;
  if (opts.anchor) {
    const a = opts.anchor.getBoundingClientRect();
    x = opts.align === 'right' ? a.right - r.width : a.left;
    y = a.bottom + 2;
  }
  if (x + r.width > window.innerWidth - 4) x = (opts.flipX !== undefined ? opts.flipX - r.width + 2 : window.innerWidth - r.width - 4);
  if (y + r.height > window.innerHeight - 4) y = Math.max(4, window.innerHeight - r.height - 4);
  menu.style.left = `${Math.max(4, x)}px`;
  menu.style.top = `${Math.max(4, y)}px`;
  openMenus.push(menu);
  if (level === 0) {
    menuCloseHook = opts.onClose || null;
    // (after the press that opened it) - only while this menu is still open: a menu closed before then left the
    // listeners on for good, and the Escape one kept swallowing every Escape (0.112)
    setTimeout(() => {
      if (!openMenus.includes(menu)) return;
      document.addEventListener('pointerdown', onDocDown, true);
      document.addEventListener('keydown', onMenuKey, true);
    }, 0);
  }
  return menu;
}

// ---------------------------------------------------------------- tooltip
let ttEl = null, ttTimer = null;
function ttNode() {
  if (!ttEl) { ttEl = h('div', { id: 'tooltip' }); document.body.append(ttEl); }
  return ttEl;
}
export function hideTooltip() { clearTimeout(ttTimer); ttNode().classList.remove('show'); }
/**
 * (0.69.0) The same tooltip at a point of the window (x, y client px: just below and right of the pointer), after
 * `delay` ms - what a canvas points at (a duct piece on a shop drawing's plan) rather than a button. null hides it.
 */
export function tooltipAt(x, y, info, { delay = 0 } = {}) {
  clearTimeout(ttTimer);
  if (!info || menuOpen()) { ttNode().classList.remove('show'); return; }
  const show = () => {
    const n = ttNode();
    n.innerHTML = '';
    n.append(h('div', { class: 'tt-title' }, h('span', null, info.title), info.key ? h('span', { class: 'tt-key' }, info.key) : null));
    if (info.desc) n.append(h('div', { class: 'tt-desc' }, info.desc));
    n.classList.add('show');
    const nr = n.getBoundingClientRect();
    let px = x + 14, py = y + 20;
    if (px + nr.width > window.innerWidth - 6) px = Math.max(6, x - nr.width - 10);
    if (py + nr.height > window.innerHeight - 6) py = Math.max(6, y - nr.height - 10);
    n.style.left = `${px}px`; n.style.top = `${py}px`;
  };
  if (delay > 0) ttTimer = setTimeout(show, delay); else show();
}
/** Rich tooltip on hover. info: {title, key, desc} or a function returning it. */
export function tooltip(el, info) {
  el.addEventListener('pointerenter', () => {
    clearTimeout(ttTimer);
    ttTimer = setTimeout(() => {
      const t = typeof info === 'function' ? info() : info;
      if (!t || menuOpen()) return;
      const n = ttNode();
      n.innerHTML = '';
      n.append(h('div', { class: 'tt-title' }, h('span', null, t.title), t.key ? h('span', { class: 'tt-key' }, t.key) : null));
      if (t.desc) n.append(h('div', { class: 'tt-desc' }, t.desc));
      n.classList.add('show');
      const r = el.getBoundingClientRect();
      const nr = n.getBoundingClientRect();
      let x = r.left, y = r.bottom + 6;
      if (x + nr.width > window.innerWidth - 6) x = window.innerWidth - nr.width - 6;
      if (y + nr.height > window.innerHeight - 6) y = r.top - nr.height - 6;
      n.style.left = `${x}px`; n.style.top = `${y}px`;
    }, 650);
  });
  el.addEventListener('pointerleave', hideTooltip);
  el.addEventListener('pointerdown', hideTooltip);
}

// ---------------------------------------------------------------- toast
let toastWrap = null;
export function toast(msg, kind = 'info', ms = 3800) {
  if (typeof document === 'undefined') return;
  if (!toastWrap) { toastWrap = h('div', { id: 'toasts' }); document.body.append(toastWrap); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  toastWrap.append(t);
  setTimeout(() => t.remove(), ms);
  return t;
}

// ---------------------------------------------------------------- modal
/**
 * modal({title, body, buttons:[{label, primary, action(close) -> false keeps open}], width, onClose, cls, key, size,
 * place, minW, minH}). The window moves by its title bar and resizes by its edges and corners (winframe.js); it opens
 * where it was left (remembered under `key`, default `modal:<title>`; give one for a title that carries a name), else
 * at `size` and where `place(el)` puts it. A press outside closes it, except in its first 500 ms (Windows' double-click
 * time): the second press of the double-click that opened it.
 */
export function modal({ title, body, buttons = [], width, onClose, cls = '', key, size = null, place = null, minW = 280, minH = 150 }) {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); onClose?.(); };
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    // only the window on top answers (Preferences opened over another window closes alone)
    if ([...document.querySelectorAll('.modal-back')].pop() !== back) return;
    e.preventDefault(); e.stopPropagation();
    // Escape closes an open menu first (a menu shown from inside the window), the window on the next press
    if (menuOpen()) closeMenus(); else close();
  };
  const foot = buttons.length ? h('div', { class: 'modal-foot' }, buttons.map((b) => h('button', {
    class: `btn${b.primary ? ' primary' : ''}`,
    onclick: async () => { const r = await b.action?.(close); if (r !== false) close(); },
  }, b.label))) : null;
  const m = h('div', { class: `modal ${cls}`, style: width ? { width: `${width}px` } : null },
    h('div', { class: 'modal-head' }, h('span', { class: 'mh-title' }, title), h('span', { class: 'fp-btn', onclick: close }, iconEl('close'))),
    h('div', { class: 'modal-body' }, body),
    foot);
  back.append(m);
  // a press outside closes it, but not the second press of the double-click that opened it (a browser row's setting)
  const opened = performance.now();
  back.addEventListener('pointerdown', (e) => { if (e.target === back && performance.now() - opened > 500) close(); });
  document.body.append(back);
  // the title bar moves the window, its edges and corners resize it (like dialogs)
  frameWindow(m, m.firstChild, { key: key === undefined ? `modal:${title}` : key, size, place, minW, minH });
  document.addEventListener('keydown', onKey, true);
  return { close, el: m };
}

/** Move a modal window by (dx, dy) pixels, keeping its title bar on screen. */
export const moveModal = (el, dx, dy) => moveWindow(el, dx, dy);

/** Simple confirm modal returning a promise of the chosen button key. */
export function ask(title, text, choices = [{ key: 'ok', label: 'OK', primary: true }, { key: 'cancel', label: 'Cancel' }], { key } = {}) {
  return new Promise((resolve) => {
    let chosen = 'cancel';
    modal({
      title, key, width: 420, body: h('div', { style: { whiteSpace: 'pre-wrap', lineHeight: '1.5' } }, text),
      buttons: choices.map((c) => ({ label: c.label, primary: c.primary, action: () => { chosen = c.key; } })),
      onClose: () => resolve(chosen),
    });
  });
}

/** Prompt for a single text value. */
export function promptText(title, label, value = '') {
  return new Promise((resolve) => {
    const inp = h('input', { class: 'inp', value });
    let result = null;
    const m = modal({
      title, width: 380,
      body: h('div', { class: 'drow' }, h('label', null, label), inp),
      buttons: [{ label: 'OK', primary: true, action: () => { result = inp.value; } }, { label: 'Cancel' }],
      onClose: () => resolve(result),
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { result = inp.value; m.close(); } });
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
  });
}

// --- 0.116.0 m116 --- a theme token's value as the page's theme sets it now (an app.css custom property: '--panel-solid',
// '--accent', ...); '' when the page has no such token. Canvases and three.js colours read the theme through this, never
// a hex of their own.
export function themeToken(name) {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch { return ''; }
}
/** A three.js-style colour set from a theme token (left as it is when the token is missing). */
export function setFromToken(color, name) { const v = themeToken(name); if (v) color.setStyle(v); return color; }
// --- end 0.116.0 m116 ---
