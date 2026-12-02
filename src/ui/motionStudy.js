// MOTION > Motion Study (the way JDCAD moves a design): a named list of steps — which machine
// axis (or user parameter) moves, from where to where, and its part of the time — that one slider in the Sliders panel
// scrubs and Play runs in the seconds given. A study is applied on OK as one undo step (Cancel changes nothing); the
// steps are a table written like PARAMETERS (Axis, From, To, Time, With Previous, delete; an add row at the bottom).
// From and To take values or expressions in the axis's units ("3 1/2 in", "95 deg", "Spread / 2").
import { h, iconEl, modal, toast } from './dom.js';
import { machineAxes, isDriven, formatValueExpr } from '../motion/values.js';
import { normalizeStudy, stepSeconds, DEFAULT_SECONDS } from '../motion/study.js';

const MAX_SECONDS = 600;

/** The first free "Motion<n>" name. */
export function nextStudyName(studies) {
  const used = new Set(studies.map((m) => m.name.toLowerCase()));
  let n = 1;
  while (used.has(`motion${n}`)) n++;
  return `Motion${n}`;
}

/** What a step can move: the machine axes that can be jogged (not following others), then the user parameters. */
function choices(doc) {
  const axes = machineAxes(doc).filter((a) => !a.driven && !a.linked && a.param).map((a) => ({ value: a.param, label: a.letter, kind: a.kind === 'rotary' ? 'angle' : 'length', axis: a }));
  const taken = new Set(axes.map((a) => a.value));
  const params = Object.entries(doc.data.params)
    .filter(([n, p]) => p.user && !taken.has(n) && !isDriven(p.expr) && p.kind !== 'count')
    .map(([n, p]) => ({ value: n, label: n, kind: p.kind }));
  return { axes, params };
}

/** "35 %", "35" or "35%" as a number above zero; NaN otherwise. */
function readPercent(text) {
  const t = String(text ?? '').replace(/%\s*$/, '').trim();
  const v = t ? Number(t) : NaN;
  return v > 0 && Number.isFinite(v) ? v : NaN;
}

/** "4.2", "4.2 s" or "4.2 sec" as seconds above zero; NaN otherwise. */
function readSeconds(text) {
  const t = String(text ?? '').replace(/\s*(s|sec|secs|seconds?)\s*$/i, '').trim();
  const v = t ? Number(t) : NaN;
  return v > 0 && v <= MAX_SECONDS ? v : NaN;
}

const pct = (v) => `${Math.round(v * 100) / 100} %`;

/** Open the dialog for a study (its id or name), or for a new one. */
export function openMotionStudy(app, key = null) {
  const mo = app.motion;
  const doc = app.doc;
  const old = key ? mo.get(key) : null;
  if (key && !old) { toast(`There is no motion study "${key}"`, 'error'); return null; }
  const { axes, params } = choices(doc);
  if (!old && !axes.length && !params.length) {
    toast('Nothing to move yet — add a machine axis (or a user parameter) first', 'info');
    return null;
  }
  const others = mo.list().filter((m) => m.id !== old?.id);
  const kindOf = (p) => doc.param(p)?.kind || 'length';
  const now = (p) => doc.paramValue(p);
  const show = (p, v) => (Number.isFinite(v) ? formatValueExpr(v, kindOf(p)) : '');

  let m = null; // the window (made below; the Name field retitles it)
  const fName = h('input', { class: 'inp', value: old ? old.name : nextStudyName(others), spellcheck: 'false' });
  const fSec = h('input', { class: 'inp', value: String(old ? old.seconds : DEFAULT_SECONDS), spellcheck: 'false' });
  const drow = (label, inp) => h('div', { class: 'drow' }, h('label', null, label), inp);

  /** An Axis select: the axes, then the parameters; a step's own choice stays listed when it can no longer be moved. */
  const axisSelect = (value) => {
    const sel = h('select', { class: 'inp', 'aria-label': 'Axis' });
    const group = (label, list) => (list.length ? h('optgroup', { label }, ...list.map((c) => h('option', { value: c.value }, c.label))) : null);
    const known = [...axes, ...params].some((c) => c.value === value);
    if (value && !known) {
      const p = doc.param(value);
      sel.append(h('option', { value }, p ? `${value} (follows others)` : `${value} (missing)`));
    }
    for (const g of [group('Machine axes', axes), group('Parameters', params)]) if (g) sel.append(g);
    sel.value = value || (axes[0] || params[0])?.value || '';
    return sel;
  };

  // the steps on screen: [{tr, sel, from, to, time, prev}]
  const rows = [];
  const table = h('table', { class: 'ptable' });
  const wrap = h('div', { class: 'ptable-wrap' }, table);
  const hint = h('div', { class: 'sl-hint ms-hint' });
  const stop = (e) => { if (e.key !== 'Escape') e.stopPropagation(); };

  const head = h('tr', null, ...['#', 'Axis', 'From', 'To', 'Time', 'With Previous', ''].map((t) => h('th', null, t)));

  const stepRow = (s) => {
    const sel = axisSelect(s.param);
    const from = h('input', { class: 'inp', value: s.from, spellcheck: 'false', 'aria-label': 'From' });
    const to = h('input', { class: 'inp', value: s.to, spellcheck: 'false', 'aria-label': 'To' });
    const time = h('input', { class: 'inp', value: pct(s.share), spellcheck: 'false', 'aria-label': 'Time' });
    const prev = h('input', { type: 'checkbox', 'aria-label': 'With Previous' });
    prev.checked = !!s.withPrev;
    const del = h('button', { class: 'btn small', title: 'Delete' }, iconEl('trash'));
    const num = h('td', { class: 'num' });
    const tr = h('tr', null, num, h('td', null, sel), h('td', null, from), h('td', null, to), h('td', null, time),
      h('td', null, h('label', { class: 'chk' }, prev)), h('td', null, del));
    const r = { tr, num, sel, from, to, time, prev };
    for (const inp of [from, to, time]) {
      inp.addEventListener('keydown', (e) => { stop(e); if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
      inp.addEventListener('input', () => { inp.classList.remove('bad'); inp.title = ''; refresh(); });
    }
    sel.addEventListener('change', () => { sel.classList.remove('bad'); sel.title = ''; refresh(); });
    prev.addEventListener('change', refresh);
    del.addEventListener('click', () => { rows.splice(rows.indexOf(r), 1); render(); });
    return r;
  };

  // the add row: an axis and, when left empty, From = where it is now, To = the far end of its travel, Time = an
  // even share
  const aSel = axisSelect('');
  const aFrom = h('input', { class: 'inp', placeholder: 'From', spellcheck: 'false', 'aria-label': 'New step from' });
  const aTo = h('input', { class: 'inp', placeholder: 'To', spellcheck: 'false', 'aria-label': 'New step to' });
  const aTime = h('input', { class: 'inp', placeholder: 'Time', spellcheck: 'false', 'aria-label': 'New step time' });
  const add = h('button', { class: 'btn small' }, iconEl('plus'), ' Add');
  const addRow = h('tr', null, h('td', null), h('td', null, aSel), h('td', null, aFrom), h('td', null, aTo), h('td', null, aTime), h('td', null), h('td', null, add));
  const addStep = () => {
    const p = aSel.value;
    if (!p) return;
    const ax = axes.find((c) => c.value === p)?.axis;
    const cur = now(p);
    let to = aTo.value.trim();
    if (!to && ax && Number.isFinite(ax.min) && Number.isFinite(ax.max)) to = show(p, Math.abs(ax.max - cur) >= Math.abs(cur - ax.min) ? ax.max : ax.min);
    let share = 100;
    if (aTime.value.trim()) {
      share = readPercent(aTime.value);
      if (!Number.isFinite(share)) { aTime.classList.add('bad'); aTime.title = 'Time: a percent above zero, e.g. 35 %'; toast(aTime.title, 'error'); return; }
    } else if (rows.length) {
      // an even share: steps still even (as added) are evened out with it; times typed by hand stay, the new step
      // takes their average
      const timed = rows.filter((r) => !r.prev.checked);
      const vals = timed.map((r) => readPercent(r.time.value));
      const even = vals.every((v) => Math.abs(v - vals[0]) < 1e-6);
      if (even) {
        share = Math.round((100 / (timed.length + 1)) * 100) / 100;
        for (const r of timed) r.time.value = pct(share);
      } else share = Math.round((vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length)) * 100) / 100;
    }
    rows.push(stepRow({ param: p, from: aFrom.value.trim() || show(p, cur), to: to || show(p, cur), share, withPrev: false }));
    aFrom.value = aTo.value = aTime.value = '';
    aTime.classList.remove('bad');
    render();
    rows[rows.length - 1].to.focus();
  };
  add.addEventListener('click', addStep);
  for (const inp of [aFrom, aTo, aTime]) inp.addEventListener('keydown', (e) => { stop(e); if (e.key === 'Enter') { e.preventDefault(); addStep(); } });

  /** The study the fields describe (shares as typed; a bad time reads as NaN and is caught on OK). */
  const read = () => normalizeStudy({
    id: old?.id || '', name: fName.value, seconds: readSeconds(fSec.value) || DEFAULT_SECONDS,
    steps: rows.map((r) => ({ param: r.sel.value, from: r.from.value, to: r.to.value, share: readPercent(r.time.value) || 1, withPrev: r.prev.checked })),
  });

  /** Step numbers, the times a With Previous step does not use, and how long each step takes. */
  function refresh() {
    rows.forEach((r, i) => {
      r.num.textContent = String(i + 1);
      const first = i === 0;
      r.prev.disabled = first;
      if (first) r.prev.checked = false;
      r.time.disabled = r.prev.checked;
    });
    const sec = readSeconds(fSec.value);
    if (!rows.length) { hint.textContent = 'Add the steps: the axis that moves, from where to where, and its part of the time.'; return; }
    const s = read();
    const each = stepSeconds({ ...s, seconds: Number.isFinite(sec) ? sec : s.seconds });
    const total = rows.reduce((a, r) => a + (r.prev.checked ? 0 : readPercent(r.time.value) || 0), 0);
    const share = Math.abs(total - 100) > 0.5 ? ` The times add up to ${pct(total)}: each step gets its part of the whole.` : '';
    hint.textContent = 'The steps run one after another (With Previous: at the same time as the step above). One slider in the Sliders panel scrubs the whole study; Play runs it in the seconds given. '
      + `Each step: ${each.map((v, i) => `${i + 1}) ${Math.round(v * 100) / 100} s`).join(', ')}.${share}`;
  }

  function render() {
    table.replaceChildren(head, ...rows.map((r) => r.tr), addRow);
    refresh();
  }

  for (const s of old ? old.steps : []) rows.push(stepRow(s));
  render();
  fSec.addEventListener('input', () => { fSec.classList.remove('bad'); refresh(); });
  // the title says the name as it is typed (MOTION STUDY — Install)
  fName.addEventListener('input', () => {
    fName.classList.remove('bad');
    const t = m?.el.querySelector('.mh-title');
    if (t) t.textContent = `MOTION STUDY — ${fName.value.trim() || (old ? old.name : 'Motion')}`;
  });

  const bad = (el, text) => { el.classList.add('bad'); el.title = text; };
  const apply = () => {
    for (const el of [fName, fSec, ...rows.flatMap((r) => [r.sel, r.from, r.to, r.time])]) { el.classList.remove('bad'); el.title = ''; }
    const problems = [];
    const name = fName.value.trim();
    if (!name) { bad(fName, 'Name: give the study a name'); problems.push(fName.title); }
    else if (others.some((m) => m.name.toLowerCase() === name.toLowerCase())) { bad(fName, `Name: another motion study is called ${name}`); problems.push(fName.title); }
    if (!Number.isFinite(readSeconds(fSec.value))) { bad(fSec, `Seconds: a number above 0, up to ${MAX_SECONDS}`); problems.push(fSec.title); }
    rows.forEach((r, i) => {
      if (!r.prev.checked && !Number.isFinite(readPercent(r.time.value))) { bad(r.time, `Step ${i + 1}: Time is a percent above zero, e.g. 35 %`); problems.push(r.time.title); }
    });
    const study = read();
    for (const p of mo.problems(study)) {
      const r = p.step === null ? null : rows[p.step];
      const el = r ? { param: r.sel, from: r.from, to: r.to, time: r.time }[p.field] : null;
      if (el) bad(el, p.text);
      problems.push(p.text);
    }
    if (problems.length) { toast(problems[0], 'error'); return false; }
    mo.save({ ...study, name }, old ? `Edit Motion Study ${name}` : `Motion Study ${name}`);
    // a new study shows where it lives: its row in the Sliders panel (as the first exploded view does)
    if (!old) app.sliders?.setOpen(true);
    return true;
  };

  const body = h('div', { class: 'ms-dlg' }, drow('Name', fName), drow('Seconds', fSec), wrap, hint);
  m = modal({
    title: `MOTION STUDY — ${old ? old.name : fName.value}`, key: 'modal:MOTION STUDY', width: 660, body,
    buttons: [{ label: 'OK', primary: true, action: () => (apply() ? undefined : false) }, { label: 'Cancel' }],
  });
  for (const f of [fName, fSec]) f.addEventListener('keydown', (e) => { stop(e); if (e.key === 'Enter') { e.preventDefault(); if (apply()) m.close(); } });
  setTimeout(() => { (old ? fName : aSel).focus(); if (old) fName.select(); }, 0);
  return { ...m, apply, rows, fields: { name: fName, seconds: fSec, add: { sel: aSel, from: aFrom, to: aTo, time: aTime, button: add } } };
}
