'use strict';
/**
 * The suite's Help in the hub (0.34.0): where its page sits and what goes in and out of it. Pure (node:test);
 * electron/main.cjs makes the view (app://jdcad/help/index.html, electron/help-preload.cjs) and moves it.
 *
 *   mode 'off'     not showing
 *   mode 'panel'   docked on the right of the window, beside the program (or Home) showing: F1, the strip's ?
 *   mode 'center'  the Help Center: a tab of its own in the strip ('help'), the whole area under it
 */

const MODES = new Set(['off', 'panel', 'center']);
const PANEL_W = 400; // the panel's width (a narrow window gives it less, never under MIN_W)
const MIN_W = 300;
const MIN_PROGRAM_W = 480; // what the program beside it keeps at least

/** The panel's width in a window `width` wide. */
function panelWidth(width, want = PANEL_W) {
  const w = Math.max(0, Math.round(Number(width) || 0));
  const p = Math.round(Math.min(Math.max(MIN_W, Number(want) || PANEL_W), 720));
  return Math.max(Math.min(p, w - MIN_PROGRAM_W), Math.min(MIN_W, w));
}

/**
 * Where the programs and Help go: { program: bounds of every program view, help: bounds or null, showHelp }.
 * content: the window's content size; area: the bounds under the tab strip (hub.viewBounds); active: the tab showing.
 */
function helpLayout(area, mode, active, want) {
  const a = { x: area.x, y: area.y, width: area.width, height: area.height };
  if (mode === 'center') return { program: a, help: a, showHelp: active === 'help' };
  if (mode === 'panel') {
    const pw = panelWidth(a.width, want);
    return { program: { ...a, width: Math.max(0, a.width - pw) }, help: { x: a.x + a.width - pw, y: a.y, width: pw, height: a.height }, showHelp: true };
  }
  return { program: a, help: null, showHelp: false };
}

const txt = (v, n = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

/** What a program page says it is doing (help-context), checked: strings capped, the run log's ids and times. */
function cleanContext(v) {
  const o = v && typeof v === 'object' ? v : {};
  const hov = o.hover && typeof o.hover === 'object' && ID_RE.test(String(o.hover.id || '')) ? { id: String(o.hover.id), label: txt(o.hover.label, 120) } : null;
  const recent = Array.isArray(o.recent) ? o.recent.slice(0, 30).filter((r) => r && ID_RE.test(String(r.id || ''))).map((r) => ({ id: String(r.id), t: Number(r.t) || 0 })) : [];
  return { area: txt(o.area, 60), ws: txt(o.ws, 60), tab: txt(o.tab, 60), mode: txt(o.mode, 30), hover: hov, recent, now: Number(o.now) || Date.now() };
}

/** What the Help page asks to open with (help:open from a program, the hub's own calls). */
function cleanOpen(v) {
  const o = v && typeof v === 'object' ? v : {};
  const mode = o.mode === 'center' ? 'center' : o.mode === 'toggle' ? 'toggle' : 'panel';
  const topic = /^[a-z0-9][a-z0-9-]{0,100}$/.test(String(o.topic || '')) ? String(o.topic) : '';
  const list = ['walkthroughs', 'shortcuts', 'whatsnew', 'glossary', 'contents'].includes(o.list) ? o.list : '';
  return { mode, topic, list, query: txt(o.query, 200) };
}

/** A Show me reply from a program page. */
function cleanShowReply(v) {
  const o = v && typeof v === 'object' ? v : {};
  return o.ok === false ? { ok: false, reason: txt(o.reason, 300) || 'That button could not be shown' } : { ok: true };
}

/** The tab order with Help's tab (after the programs) when the Help Center is open. */
const tabOrder = (tabs, mode) => [...(tabs || []), ...(mode === 'center' ? ['help'] : [])];

module.exports = { MODES, PANEL_W, MIN_W, MIN_PROGRAM_W, panelWidth, helpLayout, cleanContext, cleanOpen, cleanShowReply, tabOrder };
