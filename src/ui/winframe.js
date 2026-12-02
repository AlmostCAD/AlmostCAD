// Window frame: every floating window in JDCAD — modal windows (Preferences, Bill of Materials, Fab Check...), command
// dialogs, the floating panels (BROWSER, SLIDERS, SKETCH PALETTE) and the info cards — moves by its title bar, resizes
// by any edge or corner (a faint grip shows in the bottom-right corner), stays on screen, and opens again where it was
// left and at the size it was left (prefs.windows; Preferences > General > Reset sizes and positions).
//
//   frameWindow(el, head, {key, sizeKey, minW, minH, size, place, wrap})
//     el       the window, positioned in its layer (the full-screen modal layer, or the canvas for panels and cards)
//     head     its title bar: drag it to move (its buttons, links and fields keep their clicks)
//     key      remembered position: prefs.windows[key] = {x, y}; null = not remembered
//     sizeKey  remembered size: prefs.windows[sizeKey] = {w?, h?} (only what was resized by hand); default `key`
//     size     [w, h] to open at while nothing is remembered (else the window's natural size)
//     place    (el) => {} where to put it while no position is remembered (else where its stylesheet puts it)
//     wrap     true: everything after the head goes into a scrolling body (the info cards)
//   moveWindow(el, dx, dy)          move by pixels, title bar kept on screen
//   setWindowMemory({get, set, clear}), resetWindows()
//   resizeRect(dir, r0, dx, dy, min, area) / clampMove(r, area, headH)   pure helpers (unit tested)

const KEEP = 60; // px of the title bar that always stay on screen sideways
const FRONT_Z = '7'; // the canvas window just opened or pressed: over panels (6) and cards (5), under the hint (8) and HUDs (9+)
const DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const IGNORE = 'button, a, input, select, textarea, .fp-btn, .dc-link, [contenteditable="true"]';

let memory = { get: () => null, set: () => {}, clear: () => {} };
const framed = new Set();
let front = null;
// a window that shows, or grows when its rows arrive, stays on screen
const sizes = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
  for (const e of entries) if (!e.target._wf?.busy) fitWindow(e.target);
}) : null;

/** The app's store for remembered windows. */
export function setWindowMemory(m) { memory = m; }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * New rectangle for a drag of (dx, dy) on an edge or corner (`dir` from n s e w ne nw se sw). Rectangles are relative
 * to the area ({w, h}); the moving edges stop at the area and at the minimum size, the others stay put.
 */
export function resizeRect(dir, r0, dx, dy, min, area) {
  let { x, y, w, h } = r0;
  const mw = Math.min(min.w, area.w), mh = Math.min(min.h, area.h);
  if (dir.includes('e')) w = clamp(r0.w + dx, mw, Math.max(mw, area.w - r0.x));
  if (dir.includes('s')) h = clamp(r0.h + dy, mh, Math.max(mh, area.h - r0.y));
  if (dir.includes('w')) {
    const nx = clamp(r0.x + dx, Math.min(0, r0.x), r0.x + r0.w - mw);
    w = r0.w + (r0.x - nx); x = nx;
  }
  if (dir.includes('n')) {
    const ny = clamp(r0.y + dy, Math.min(0, r0.y), r0.y + r0.h - mh);
    h = r0.h + (r0.y - ny); y = ny;
  }
  return { x, y, w, h };
}

/** Where a window may go: its title bar stays on screen (all of it up and down, KEEP pixels of it sideways). */
export function clampMove(r, area, headH = 30) {
  return {
    x: clamp(r.x, Math.min(0, KEEP - r.w), Math.max(0, area.w - KEEP)),
    y: clamp(r.y, 0, Math.max(0, area.h - headH)),
  };
}

/** A window's rectangle relative to its layer, and the layer's size. */
function rectOf(el) {
  const r = el.getBoundingClientRect(), a = el.parentElement.getBoundingClientRect();
  return { r: { x: r.left - a.left, y: r.top - a.top, w: r.width, h: r.height }, area: { w: a.width, h: a.height } };
}

/** From wherever the stylesheet puts it to explicit left / top (and its current width, so moving never reflows it). */
function pin(el) {
  if (el._wf.pinned || !el.getClientRects().length) return;
  const { r } = rectOf(el);
  Object.assign(el.style, { position: 'absolute', left: `${r.x}px`, top: `${r.y}px`, right: 'auto', bottom: 'auto', margin: '0', transform: 'none', width: `${r.w}px` });
  el._wf.pinned = true;
}

/** An explicit width and / or height (wf-sized-w / -h: the body then fills the window and scrolls). */
function setSize(el, w, h) {
  if (w !== undefined) { el.style.width = `${Math.round(w)}px`; el.style.maxWidth = 'none'; el.classList.add('wf-sized-w'); }
  if (h !== undefined) { el.style.height = `${Math.round(h)}px`; el.style.maxHeight = 'none'; el.classList.add('wf-sized-h'); }
}

/**
 * Keep a window inside its layer: back on screen, and smaller when the layer got smaller than the window. A window
 * still where its stylesheet puts it is left alone while it fits.
 */
export function fitWindow(el) {
  const f = el._wf;
  if (!f || !el.isConnected || !el.getClientRects().length) return;
  let { r, area } = rectOf(el);
  if (!area.w || !area.h) return;
  if (!f.pinned) {
    if (r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= area.w + 0.5 && r.y + r.h <= area.h + 0.5) return;
    pin(el);
  }
  if (r.w > area.w + 0.5) el.style.width = `${Math.floor(area.w)}px`;
  if (el.classList.contains('wf-sized-h') && r.h > area.h + 0.5) el.style.height = `${Math.floor(area.h)}px`;
  ({ r } = rectOf(el));
  // all of it on screen when it fits, else its top left
  const x = clamp(r.x, 0, Math.max(0, area.w - r.w)), y = clamp(r.y, 0, Math.max(0, area.h - r.h));
  el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(y)}px`;
}

/** Move a window by (dx, dy) pixels, its title bar kept on screen. */
export function moveWindow(el, dx, dy) {
  if (!el._wf) return;
  pin(el);
  const { r, area } = rectOf(el);
  const p = clampMove({ ...r, x: r.x + dx, y: r.y + dy }, area, el._wf.head.offsetHeight || 30);
  el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
}

/** Remember where the window is (a resize from the top or left moves it too) and, after a resize, its size. */
function remember(el, what) {
  const f = el._wf;
  const { r } = rectOf(el);
  const put = (k, v) => { if (k) memory.set(k, { ...(memory.get(k) || {}), ...v }); };
  put(f.key, { x: Math.round(r.x), y: Math.round(r.y) });
  if (what === 'size') {
    const v = {};
    if (el.classList.contains('wf-sized-w')) v.w = Math.round(r.w);
    if (el.classList.contains('wf-sized-h')) v.h = Math.round(r.h);
    put(f.sizeKey, v);
  }
}

/** Put a framed window back where and how it opens by default. */
function restoreDefault(el) {
  const f = el._wf;
  for (const k of ['position', 'left', 'top', 'right', 'bottom', 'margin', 'transform', 'width', 'height', 'maxWidth', 'maxHeight', 'zIndex']) el.style[k] = f.initial[k];
  el.classList.remove('wf-sized-w', 'wf-sized-h');
  f.pinned = false;
  if (f.size) { pin(el); setSize(el, f.size[0], f.size[1]); fitWindow(el); }
  f.place?.(el);
}

/** Every open window back to its default place and size, and nothing remembered. */
export function resetWindows() {
  memory.clear();
  front = null;
  for (const el of framed) if (el.isConnected) restoreDefault(el); else framed.delete(el);
  document.dispatchEvent(new CustomEvent('wf-reset'));
}

/** The canvas window in use sits over the other panels and cards; it gets its own z-index back when another is used. */
function raise(el) {
  if (front === el) return;
  if (front?.isConnected) front.style.zIndex = front._wf.initial.zIndex || '';
  el.style.zIndex = FRONT_Z;
  front = el;
}

export function frameWindow(el, head, { key = null, sizeKey = key, minW = 240, minH = 120, size = null, place = null, wrap = false } = {}) {
  if (el._wf) return el._wf;
  // windows closed since (a closed dialog, a card replaced by the next one) are let go
  for (const x of framed) if (!x.isConnected) { framed.delete(x); sizes?.unobserve(x); if (front === x) front = null; }
  // never smaller than the stylesheet allows (a card's min-width)
  const cs = getComputedStyle(el);
  minW = Math.max(minW, parseFloat(cs.minWidth) || 0);
  minH = Math.max(minH, parseFloat(cs.minHeight) || 0);
  const f = el._wf = { head, key, sizeKey, minW, minH, size, place, pinned: false, initial: {} };
  for (const k of ['position', 'left', 'top', 'right', 'bottom', 'margin', 'transform', 'width', 'height', 'maxWidth', 'maxHeight', 'zIndex']) f.initial[k] = el.style[k];
  el.classList.add('wf');
  head.classList.add('wf-head');
  if (wrap) {
    const body = document.createElement('div');
    body.className = 'wf-body';
    for (const c of [...el.childNodes]) if (c !== head) body.append(c);
    el.append(body);
  }
  for (const d of DIRS) {
    const z = document.createElement('div');
    z.className = `wf-rz wf-${d}`;
    z.addEventListener('pointerdown', (e) => startResize(e, el, d));
    el.append(z);
  }
  const grip = document.createElement('div');
  grip.className = 'wf-grip';
  el.append(grip);
  head.addEventListener('pointerdown', (e) => startMove(e, el));
  // the canvas window just opened or last used comes to the front (modal windows stack by opening order)
  if (!el.classList.contains('modal')) {
    el.addEventListener('pointerdown', () => raise(el), true);
    raise(el);
  }
  framed.add(el);
  sizes?.observe(el);

  // open where it was left (else its default size and place)
  const restore = () => {
    const pos = key ? memory.get(key) : null;
    const sz = sizeKey ? memory.get(sizeKey) : null;
    if (sz && (sz.w || sz.h)) { pin(el); setSize(el, sz.w, sz.h); } else if (size) { pin(el); setSize(el, size[0], size[1]); }
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      pin(el);
      el.style.left = `${pos.x}px`; el.style.top = `${pos.y}px`;
    } else if (place) place(el);
    fitWindow(el);
  };
  if (el.getClientRects().length) restore();
  else {
    // hidden for now (a closed panel): it goes where it belongs the first time it shows
    const ro = new ResizeObserver(() => { if (el.getClientRects().length) { ro.disconnect(); restore(); } });
    ro.observe(el);
  }
  return f;
}

function startMove(e, el) {
  if (e.button !== 0 || e.target.closest(IGNORE)) return;
  const head = el._wf.head;
  const x0 = e.clientX, y0 = e.clientY;
  let started = false, r0 = null, area = null;
  head.setPointerCapture?.(e.pointerId);
  const onMove = (ev) => {
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    if (!started) {
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      started = true;
      pin(el);
      ({ r: r0, area } = rectOf(el));
      el.classList.add('wf-moving');
    }
    const p = clampMove({ ...r0, x: r0.x + dx, y: r0.y + dy }, area, head.offsetHeight || 30);
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
  };
  const onUp = () => {
    head.removeEventListener('pointermove', onMove);
    head.removeEventListener('pointerup', onUp);
    head.removeEventListener('pointercancel', onUp);
    if (started) { el.classList.remove('wf-moving'); remember(el, 'pos'); el.dispatchEvent(new CustomEvent('wf-moved', { bubbles: true })); }
  };
  head.addEventListener('pointermove', onMove);
  head.addEventListener('pointerup', onUp);
  head.addEventListener('pointercancel', onUp);
}

function startResize(e, el, dir) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  const z = e.currentTarget;
  const x0 = e.clientX, y0 = e.clientY;
  const f = el._wf;
  let r0 = null, area = null; // a click that does not move changes nothing
  z.setPointerCapture?.(e.pointerId);
  const onMove = (ev) => {
    if (!r0) {
      if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 3) return; // like a move: a shaky click is a click
      pin(el);
      ({ r: r0, area } = rectOf(el));
      f.busy = true;
      el.classList.add('wf-resizing');
    }
    const n = resizeRect(dir, r0, ev.clientX - x0, ev.clientY - y0, { w: f.minW, h: f.minH }, area);
    setSize(el, dir.includes('e') || dir.includes('w') ? n.w : undefined, dir.includes('n') || dir.includes('s') ? n.h : undefined);
    el.style.left = `${n.x}px`; el.style.top = `${n.y}px`;
  };
  const onUp = () => {
    z.removeEventListener('pointermove', onMove);
    z.removeEventListener('pointerup', onUp);
    z.removeEventListener('pointercancel', onUp);
    if (!r0) return;
    f.busy = false;
    el.classList.remove('wf-resizing');
    remember(el, 'size');
    el.dispatchEvent(new CustomEvent('wf-moved', { bubbles: true }));
  };
  z.addEventListener('pointermove', onMove);
  z.addEventListener('pointerup', onUp);
  z.addEventListener('pointercancel', onUp);
}

// the app window got smaller: every window back inside it
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    for (const el of framed) if (el.isConnected) fitWindow(el); else { framed.delete(el); sizes?.unobserve(el); }
  });
}
