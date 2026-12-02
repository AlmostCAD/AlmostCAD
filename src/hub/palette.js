// The hub's command palette (Ctrl+K anywhere in the hub): one search box over the program showing. Main fills it
// (electron/palette.cjs, palette-preload.cjs: window.jdpalette) with that program's commands — where each lives, its
// keys, whether it can run now and why not —, the programs to switch to and the recent files; this page searches them
// (palette-search.js), and runs the pick through main. Keyboard first: type, ↑ / ↓ (Tab / Shift+Tab), Enter, Esc.
import { h, iconEl } from '../ui/dom.js';
import { paletteSections } from './palette-search.js';

const bridge = window.jdpalette;
const root = document.getElementById('palette');
const input = h('input', { class: 'inp', placeholder: 'Search commands…', spellcheck: 'false', 'aria-label': 'Search commands', 'aria-controls': 'pal-list', autocomplete: 'off' });
const where = h('span', { class: 'pal-where' });
const list = h('div', { class: 'tbx-list', id: 'pal-list', role: 'listbox', 'aria-label': 'Commands' });
const msg = h('span', { class: 'pal-msg' });
const keysHint = h('span', null, '↑↓ Move   Enter Run   Esc Close');
root.append(h('div', { class: 'tbx-search' }, iconEl('search'), input, where), list, h('div', { class: 'pal-foot' }, msg, keysHint));

let data = { program: '', programName: '', commands: [], programs: [], files: [], recent: [], note: '' };
let rows = []; // [{ el, item }]
let at = -1;
let busy = false;

// the theme follows AlmostCAD's setting (main points every page's prefers-color-scheme at it)
const mq = window.matchMedia('(prefers-color-scheme: light)');
const applyTheme = () => { document.documentElement.dataset.theme = mq.matches ? 'light' : 'dark'; };
mq.addEventListener?.('change', applyTheme);
applyTheme();

function say(text, kind = '') {
  msg.textContent = text || '';
  msg.className = `pal-msg${kind ? ` ${kind}` : ''}`;
  msg.title = text || '';
}

function iconOf(item) {
  if (item.svg) { const s = h('span', { class: 'mi-ico' }); s.innerHTML = item.svg; return s; }
  // a program and a file show the program's own tab icon (the tab strip's app-<id>); Home its house
  if (item.kind === 'program') return iconEl(item.id === 'home' ? 'home' : `app-${item.id}`, 'mi-ico');
  if (item.kind === 'file') return iconEl(`app-${item.program}`, 'mi-ico');
  return item.icon ? iconEl(item.icon, 'mi-ico') : h('span', { class: 'mi-ico' });
}

function render() {
  const sections = paletteSections(data, input.value, { recent: data.recent });
  list.replaceChildren();
  rows = [];
  for (const s of sections) {
    list.append(h('div', { class: 'menu-head', role: 'presentation' }, s.head));
    for (const item of s.items) {
      const off = item.enabled === false;
      const sub = off ? item.reason : item.where;
      const el = h('div', { class: 'menu-item pal-row', role: 'option', id: `pal-${rows.length}`, 'aria-disabled': off ? 'true' : null, title: off ? `${item.label}: ${item.reason}` : item.where || item.label },
        iconOf(item),
        h('span', { class: 'mi-label' }, h('span', { class: 'pal-name' }, item.label), sub ? h('span', { class: 'pal-sub' }, sub) : null),
        item.keys ? h('span', { class: 'mi-key' }, item.keys) : null);
      const i = rows.length;
      el.addEventListener('pointermove', () => { if (at !== i) move(i, false); });
      el.addEventListener('click', () => { move(i, false); pick(); });
      rows.push({ el, item });
      list.append(el);
    }
  }
  if (!rows.length) {
    const q = input.value.trim();
    list.append(h('div', { class: 'pal-empty' }, q ? `Nothing in ${data.programName || 'the hub'} matches "${q}"` : 'Type what you want to do'));
  }
  // the best match is lit, even greyed (Enter then says why: a weaker row that can run is never run in its place)
  move(rows.length ? 0 : -1, true);
  if (data.note && !input.value.trim()) say(data.note, 'warn');
  else say('');
}

function move(i, reveal = true) {
  if (at >= 0 && rows[at]) rows[at].el.classList.remove('hot');
  at = i;
  const r = rows[at];
  if (r) {
    r.el.classList.add('hot');
    input.setAttribute('aria-activedescendant', r.el.id);
    if (reveal) r.el.scrollIntoView({ block: 'nearest' });
    // a greyed row says why at the foot too
    if (r.item.enabled === false) say(`${r.item.label}: ${r.item.reason}`, 'warn');
    else if (msg.classList.contains('warn') && msg.textContent !== data.note) say('');
  } else input.removeAttribute('aria-activedescendant');
}

async function pick() {
  const r = rows[at];
  if (!r || busy) return;
  if (r.item.enabled === false) { say(`${r.item.label}: ${r.item.reason}`, 'warn'); return; }
  busy = true;
  try {
    const res = await bridge.run({ kind: r.item.kind, key: r.item.key, id: r.item.id, ws: r.item.ws || '', program: r.item.program || data.program });
    if (res && res.ok === false) say(res.reason || 'That could not run', 'warn');
  } catch (e) {
    say(String((e && e.message) || e), 'warn');
  } finally {
    busy = false;
  }
}

input.addEventListener('input', render);
document.addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === 'Escape') { e.preventDefault(); bridge.close(); return; }
  if (k === 'ArrowDown' || (k === 'Tab' && !e.shiftKey)) { e.preventDefault(); if (rows.length) move((at + 1) % rows.length); return; }
  if (k === 'ArrowUp' || (k === 'Tab' && e.shiftKey)) { e.preventDefault(); if (rows.length) move((at - 1 + rows.length) % rows.length); return; }
  if (k === 'PageDown') { e.preventDefault(); if (rows.length) move(Math.min(rows.length - 1, at + 8)); return; }
  if (k === 'PageUp') { e.preventDefault(); if (rows.length) move(Math.max(0, at - 8)); return; }
  if ((k === 'Home' || k === 'End') && e.ctrlKey) { e.preventDefault(); if (rows.length) move(k === 'Home' ? 0 : rows.length - 1); return; }
  if (k === 'Enter') { e.preventDefault(); pick(); return; }
  if (document.activeElement !== input && k.length === 1 && !e.ctrlKey && !e.altKey) input.focus();
});

bridge.onShow((d) => {
  data = { program: '', programName: '', commands: [], programs: [], files: [], recent: [], note: '', ...(d || {}) };
  where.textContent = data.programName ? `in ${data.programName}` : '';
  input.value = '';
  render();
  input.focus();
});
window.palette = { state: () => ({ query: input.value, rows: rows.map((r) => ({ label: r.item.label, kind: r.item.kind, enabled: r.item.enabled !== false, sub: r.el.querySelector('.pal-sub')?.textContent || '', keys: r.item.keys || '' })), at, heads: [...list.querySelectorAll('.menu-head')].map((x) => x.textContent), msg: msg.textContent, program: data.program }) };
bridge.ready();
