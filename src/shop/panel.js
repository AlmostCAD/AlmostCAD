// SHOP workspace: the floating panels the simulations show (TOOLPATH CHECK, BEND SEQUENCE, ROLL FORMING ...), written
// the way the canvas panels are (the Build Steps panel, the Sliders panel): a `.fpanel` with its CAPS title, Collapse
// and Close, framed (moved / sized / remembered) by frameWindow, inside the canvas; `.dgroup` sections; a foot for the
// run row (as a command dialog's); check rows with the Fab Check's severity icons (and the checks that passed, with
// the check mark); step rows written like the browser's rows; the small icon buttons and the speed buttons (.seg).
import { h, iconEl, tooltip, toast } from '../ui/dom.js';
import { frameWindow } from '../ui/winframe.js';

const SEV_ICON = { error: 'error', warn: 'warning', info: 'info', ok: 'check' };
const SEV_WORD = { error: 'Error', warn: 'Warning', info: 'Note', ok: 'Passed' };

/**
 * A floating SHOP panel in the canvas. opts: { id, title (CAPS), key (window memory), minW, minH, onClose }
 * -> { el, head, body, foot, setTitle(t), show(), hide(), close(), get shown }
 */
export function shopPanel(app, { id, title, key, minW = 260, minH = 120, onClose }) {
  const body = h('div', { class: 'fpanel-body' });
  const titleEl = h('span', { class: 'fp-title' }, title);
  const el = h('div', { id, class: 'fpanel shop-panel' });
  const head = h('div', { class: 'fpanel-head' }, titleEl,
    h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => el.classList.toggle('collapsed') }, iconEl('chevron-down')),
    h('span', { class: 'fp-btn', title: 'Close', onclick: () => p.close() }, iconEl('close')));
  // the run row (Run / Step / Stop, the speed, where the player is) stays in sight below the body, as a command
  // dialog's OK / Cancel do (fill() puts a runSection there)
  const foot = h('div', { class: 'fpanel-foot' });
  el.append(head, body, foot);
  el.style.display = 'none';
  app.ui.canvasWrap.append(el);
  frameWindow(el, head, { key: key || id, minW, minH });
  const p = {
    el, head, body, foot,
    setTitle(t) { titleEl.textContent = t; },
    show() { el.style.display = ''; el.classList.remove('collapsed'); },
    hide() { el.style.display = 'none'; },
    close() { el.style.display = 'none'; onClose?.(); },
    get shown() { return el.style.display !== 'none'; },
  };
  return p;
}

/** A panel section: CAPS head and its body (`.dgroup`). */
export function section(title, ...children) {
  return h('div', { class: 'dgroup' }, title ? h('div', { class: 'dgroup-head' }, title) : null, h('div', { class: 'dgroup-body' }, ...children));
}

/**
 * Fill a panel's body (what is not there — null, false — is left out); a runSection goes in the panel's foot, below
 * the body, so the run row stays in sight however long the body gets.
 */
export function fill(body, ...children) {
  const foot = body.parentElement?.querySelector(':scope > .fpanel-foot');
  body.innerHTML = '';
  if (foot) foot.innerHTML = '';
  for (const c of children.flat(Infinity)) {
    if (!c) continue;
    if (foot && c.classList?.contains('sp-run')) foot.append(c);
    else body.append(c);
  }
}

/** A simulation's run row and what goes with it (the status line): fill() puts it in the panel's foot. */
export function runSection(...children) {
  return h('div', { class: 'sp-run' }, ...children);
}

/** What a panel knows about the job, as the info cards write it: [[label, value, tip?], ...] (rows with no value skipped). */
export function infoRows(rows) {
  return h('div', { class: 'sp-info' }, rows.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '').map(([k, v, tip]) =>
    h('div', { class: 'dc-row', title: tip || undefined }, h('span', { class: 'dc-k' }, k), h('span', { class: 'dc-v' }, v))));
}

/**
 * A row with a value box that commits as it is left (0.106.0: the PROPERTIES rows of TAKEOFF's MODIFY, now shared with
 * BUILDING): label, text. Enter leaves the box (which commits), Escape puts the text back and clears `.bad`, the keys
 * never reach the canvas, a blank or unchanged box puts the text back. `on(t)` takes the typed text and answers `false`
 * when it refuses (the box is marked `.bad`; a throw is the error toast and the same), `'same'` when it asks for
 * nothing new (the text goes back, no mark), anything else when it took it.
 * opts: tip (the row's tooltip), placeholder, maxlength, norm (text read from the box, default trimmed), allowEmpty
 * (a blank box is a value: the system and scope tags clear that way), enterCommits (Enter commits at once and the
 * box keeps the focus: a list's pick; one commit at a time), datalist { id, options } (the box's suggestions; one picked
 * from the list is committed at once).
 */
export function editRow(label, text, on, { tip = '', placeholder = '', maxlength, norm = (v) => v.trim(), allowEmpty = false, enterCommits = false, datalist = null } = {}) {
  const attrs = { class: 'inp', value: text, spellcheck: 'false', placeholder, 'aria-label': label };
  if (maxlength != null) attrs.maxlength = String(maxlength);
  if (datalist) attrs.list = datalist.id;
  const inp = h('input', attrs);
  let done = false;
  const commit = () => {
    if (enterCommits && done) return;
    const t = norm(inp.value);
    if ((!t && !allowEmpty) || t === text) { inp.value = text; inp.classList.remove('bad'); return; }
    if (enterCommits) done = true;
    let ok = false, res;
    try { res = on(t); ok = res !== false; } catch (e) { toast(e.message, 'error', 4000); ok = false; }
    if (res === 'same') { inp.value = text; inp.classList.remove('bad'); return; }
    if (!ok) done = false;
    inp.classList.toggle('bad', !ok);
  };
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (enterCommits) commit(); else inp.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); inp.value = text; inp.classList.remove('bad'); inp.blur(); }
    e.stopPropagation();
  });
  inp.addEventListener('change', commit);
  if (datalist && enterCommits) inp.addEventListener('input', (e) => { if (e.inputType === 'insertReplacementText' || e.inputType === undefined) commit(); });
  return h('div', { class: 'drow', title: tip || undefined }, h('label', null, label), inp,
    datalist ? h('datalist', { id: datalist.id }, datalist.options.map((v) => h('option', { value: v }))) : null);
}

/**
 * A row with a list box that commits at once: options [[value, words], ...], the value shown. `on(value)` answers false
 * when it refuses: the box goes back to what it was and `refused()` (the panel draws itself again) runs.
 */
export function selectRow(label, options, value, on, { refused = null } = {}) {
  // a long name is cut to its first two comma parts ("Partition, 3 5/8" studs") as the draw tools' lists do (the whole name when two would
  // read the same); the whole name is the box's title
  const cut = options.map(([, w]) => String(w).split(',').slice(0, 2).join(',').trim() || String(w));
  const clash = new Set(cut).size !== cut.length;
  const sel = h('select', { class: 'inp', 'aria-label': label }, options.map(([v, w], i) => h('option', { value: v, title: w }, clash ? w : cut[i])));
  const full = () => options.find(([v]) => v === sel.value)?.[1] || '';
  sel.value = value;
  sel.title = full();
  sel.addEventListener('change', () => { sel.title = full(); if (!on(sel.value)) { sel.value = value; sel.title = full(); refused?.(); } });
  return h('div', { class: 'drow' }, h('label', null, label), sel);
}

/** The not-ready / empty / note text of a panel. */
export const hint = (text) => h('div', { class: 'sl-hint' }, text);

/**
 * A small button with an icon and a label, written like the Build Steps and Sliders panels' (a third copy); primary
 * for a simulation's Run / Play (the design draws it so).
 */
export function button(label, icon, onclick, disabled, title, { primary = false } = {}) {
  const b = h('button', { class: `btn small${primary ? ' primary' : ''}`, onclick, title }, iconEl(icon), label);
  b.disabled = !!disabled;
  return b;
}

/** The speed buttons (1x 4x 16x) in the project's segmented control. -> { el, set(k) } */
export function speedSeg(speeds, current, onPick) {
  const btns = speeds.map((k) => {
    const b = h('button', { class: k === current ? 'on' : '', onclick: () => { set(k); onPick(k); } }, `${k}x`);
    tooltip(b, { title: k === 1 ? 'Real speed' : `${k} times faster` });
    return [k, b];
  });
  const set = (k) => { for (const [v, b] of btns) b.classList.toggle('on', v === k); };
  return { el: h('div', { class: 'seg sp-speed' }, btns.map(([, b]) => b)), set };
}

/**
 * The checks of a simulation: the Fab Check's severity icons for what needs a look, the check mark (green) for what
 * passed. checks: [{ key, sev: 'error' | 'warn' | 'info' | 'ok', text, at }]; a click picks a finding (onPick(check))
 * and a second click lets it go (onPick(null)). -> { el, select(key) }
 */
export function checkRows(checks, { onPick, selected = null } = {}) {
  const rows = [];
  const el = h('div', { class: 'sp-checks' });
  for (const c of checks) {
    const ic = Object.assign(iconEl(SEV_ICON[c.sev] || 'info', `cl-ic fab-sev ${c.sev}`), { title: SEV_WORD[c.sev] || '' });
    // a row that does something when clicked is a finding (it lights on hover); without onPick nothing is clickable (0.114.0)
    const r = h('div', { class: `sp-check${c.key === selected ? ' sel' : ''}${c.sev !== 'ok' && onPick ? ' finding' : ''}` }, ic, h('span', { class: 'sp-text' }, c.text));
    if (c.sev !== 'ok' && onPick) r.onclick = () => { const on = !r.classList.contains('sel'); select(on ? c.key : null); onPick(on ? c : null); };
    rows.push([c.key, r]);
    el.append(r);
  }
  const select = (key) => { for (const [k, r] of rows) r.classList.toggle('sel', k === key); };
  return { el, select };
}

/**
 * Step rows written like the browser's rows (the empty twisty slot, the icon, the name, a badge): steps =
 * [{ label, icon, badge, title, done, status }], the one shown `.selected`; done ones carry the check mark as their
 * status, or the browser's error / warning mark when a step has a problem (status 'error' | 'warn').
 * -> { el, rows, setCurrent(i, doneUpTo) }
 */
export function stepRows(steps, { onPick } = {}) {
  const el = h('div', { class: 'sp-steps' });
  const rows = steps.map((s, i) => {
    const mark = s.status === 'error' ? iconEl('error', 'tstatus sp-done error') : s.status === 'warn' ? iconEl('warning', 'tstatus sp-done warn') : iconEl('check', 'tstatus sp-done');
    const r = h('div', { class: 'tree-row', title: s.title || undefined, style: { paddingLeft: '4px' } },
      iconEl('chevron-right', 'tw empty'), iconEl(s.icon || 'build-step', 'ti'), h('span', { class: 'tn' }, s.label),
      s.badge ? h('span', { class: 'badge' }, s.badge) : null, mark);
    r.onclick = () => onPick?.(i);
    el.append(r);
    return r;
  });
  const setCurrent = (i, doneUpTo = i - 1) => rows.forEach((r, k) => { r.classList.toggle('selected', k === i); r.classList.toggle('done', k <= doneUpTo); });
  return { el, rows, setCurrent };
}
