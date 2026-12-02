// CRASH CHECK window (non-modal, written like FAB CHECK): a motion study run through, the parts that run into each
// other while it moves — when (the part of the study) and how much (the overlap) — and the close calls: parts that move
// against each other and come closer than the Clearance (round 9; prefs.crashClearance, inches). Export CSV… saves it
// as the clearance report. Click a crash to select its two
// parts, see that moment (the study moves there, one undo step) and pin the spot; click again to let go; double-click
// to zoom to it. Re-check runs it again. The check itself is src/motion/crash.js.
import * as THREE from 'three';
import { h, modal, toast, iconEl, moveModal } from './dom.js';
import { bodyName } from '../fab/run.js';
import { runCrashCheck, crashReportCSV, CRASH_SAMPLES, CLEARANCE } from '../motion/crash.js';
import { parseLength } from '../core/units.js';
import { host } from '../io/host.js';

let current = null;

const plural = (n, w) => `${w}${n === 1 ? '' : 's'}`;
const crashes = (n) => (n === 1 ? 'crash' : 'crashes');
const pc = (t) => `${Math.round(t * 100)} %`;
const vol = (v) => `${v < 0.01 ? v.toFixed(3) : v.toFixed(2)} in³`;

/** "38–46 % of Install", or "at 40 % of Install" for one place. */
export function whenText(c, name) {
  const a = Math.round(c.from * 100), b = Math.round(c.to * 100);
  return a === b ? `at ${a} % of ${name}` : `${a}–${b} % of ${name}`;
}

/** Open the crash check of a study (its id or name; the first study when none is given) and run it. */
export async function openCrashCheck(app, key = null) {
  const mo = app.motion;
  const study = key ? mo?.get(key) : mo?.studyInUse();
  if (!study) { toast(key ? `There is no motion study "${key}"` : 'No motion study yet — make one with Motion Study on the SOLID tab.', 'info'); return null; }
  const problems = mo.problems(study);
  if (problems.length) { toast(`${study.name}: ${problems[0].text}`, 'error'); return null; }
  const why0 = app.sliders?.blocked();
  if (why0) { toast(why0.replace('to use the sliders', 'to run the crash check'), 'warn'); return null; }
  if (current) current.close();
  mo.pause();
  app.live?.stopGlide();

  const st = { res: null, busy: false, done: 0, total: CRASH_SAMPLES + 1, sel: null, pin: null, cancel: false, run: null };
  const clr0 = Number(app.prefs.crashClearance);
  st.clearance = Number.isFinite(clr0) && clr0 >= 0 ? clr0 : CLEARANCE;
  const fClear = h('input', { class: 'inp cl-clear', value: app.fmtLen(st.clearance), spellcheck: 'false', 'aria-label': 'Clearance', title: 'How close two parts that move against each other may come before the check says so (0: no clearance check). Re-check uses it.' });
  const readClear = () => {
    try { const v = parseLength(fClear.value); if (Number.isFinite(v) && v >= 0 && v <= 24) return v; } catch { /* */ }
    return NaN;
  };
  fClear.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); run(); } });
  fClear.addEventListener('input', () => fClear.classList.remove('bad'));
  const gapText = (c) => (c.touches ? 'touches' : `${app.fmtLen(c.d)} apart`);
  const nameOf = (id) => bodyName(app, id);
  const summary = h('div', { class: 'cl-sum' });
  const table = h('table', { class: 'cl-table' });
  const why = h('div', { class: 'fab-why' });

  const clearPin = () => { st.pin?.remove(); st.pin = null; };
  function showPin(c) {
    clearPin();
    const spot = c?.worst?.at || c?.at;
    if (!spot) return;
    // on the part that moves: pulled apart with it in an exploded view
    st.pin = app.vp.addLabel(h('div', { class: `fab-pin ${c.worst ? 'error' : 'warn'}` }, '!'), spot, { dx: -8, dy: -8, bodyId: c.a });
  }

  const keyOf = (c) => `${c.worst ? 'crash' : 'close'}|${c.a}|${c.b}|${c.from ?? c.t}`;
  const tOf = (c) => (c.worst ? c.worst.t : c.t);
  async function selectCrash(c, tr) {
    st.sel = c ? keyOf(c) : null;
    for (const x of table.querySelectorAll('tr.sel')) x.classList.remove('sel');
    if (c) tr?.classList.add('sel');
    app.setSelection(c ? [c.a, c.b].filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })) : []);
    clearPin();
    renderWhy();
    if (!c) { app.vp.requestRender(); return; }
    // the study at the worst moment, then the spot pinned there
    if (!app.sliders?.blocked()) await mo.goTo(study.id, tOf(c), { glide: true });
    if (st.sel === keyOf(c)) showPin(c);
    app.vp.requestRender();
  }

  /** Zoom round the spot (a quarter of the two parts' size, at least an inch), as FAB CHECK zooms to a finding. */
  function zoomTo(c) {
    // where the parts are shown (pulled apart in an exploded view)
    const shown = (id) => new THREE.Vector3(...app.vp.bodyOffset(id));
    const box = new THREE.Box3();
    for (const id of [c.a, c.b]) {
      const g = app.vp.bodies.get(id)?.mesh?.geometry;
      if (!g) continue;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(g.boundingBox.clone().translate(shown(id)));
    }
    const spot = c.worst?.at || c.at;
    if (spot) {
      // a ball around the spot fills the view (fitting a box around it would show √3 times as much)
      const r = Math.max(1, box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() * 0.25);
      app.vp.nav.fitSphere(new THREE.Vector3(...spot).add(shown(c.a)), r);
    } else if (!box.isEmpty()) app.vp.fitBox(box);
    else return;
    // the fit lands in the middle of the view; when this window covers that, fit into the open space beside it
    const cv = app.vp.dom.getBoundingClientRect();
    const w = m.el.getBoundingClientRect();
    const cx = cv.left + cv.width / 2, cy = cv.top + cv.height / 2, pad = Math.min(cv.width, cv.height) * 0.15;
    if (!(w.left < cx + pad && w.right > cx - pad && w.top < cy + pad && w.bottom > cy - pad)) return;
    // the browser panel floats over the left of the view: the open space starts right of it; the Sliders and Build
    // Steps panels float over the right: it ends left of them
    const br = document.getElementById('browser')?.getBoundingClientRect();
    const left0 = br && br.width > 0 && br.right < cx ? Math.max(cv.left, br.right) : cv.left;
    const right0 = Math.min(cv.right, ...['sliders', 'build'].map((id) => document.getElementById(id)?.getBoundingClientRect()).filter((r) => r && r.width > 0 && r.left > cx).map((r) => r.left));
    const open = [
      [left0, cv.top, right0, Math.min(cv.bottom, w.top)], [left0, Math.max(cv.top, w.bottom), right0, cv.bottom],
      [left0, cv.top, Math.min(right0, w.left), cv.bottom], [Math.max(cv.left, w.right), cv.top, right0, cv.bottom],
    // the fit filled the view's smaller side: an open space holds it at (its smaller side / the view's smaller side)
    ].map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, fit: Math.min(x1 - x0, y1 - y0) / Math.min(cv.width, cv.height) })).filter((r) => r.fit > 0.12);
    if (!open.length) return;
    const best = open.reduce((a, r) => (r.fit > a.fit ? r : a));
    const nav = app.vp.nav;
    const target = nav.target.clone();
    nav.zoomAt(best.fit * 0.92, target);
    nav.pan((best.x0 + best.x1) / 2 - cx, (best.y0 + best.y1) / 2 - cy, target);
  }

  function renderWhy() {
    why.innerHTML = '';
    const res = st.res;
    const near = res?.close?.find((x) => keyOf(x) === st.sel);
    if (near) {
      why.append(h('b', null, near.touches ? `${nameOf(near.a)} touches ${nameOf(near.b)}. ` : `${nameOf(near.a)} comes within ${app.fmtLen(near.d)} of ${nameOf(near.b)}. `),
        `Closest at ${pc(near.t)} of ${study.name} (${Math.round(near.t * study.seconds * 10) / 10} s), as one moves against the other; the clearance asked is ${app.fmtLen(res.clearance)}. The study is shown at that moment.`);
      return;
    }
    const c = res?.crashes.find((x) => keyOf(x) === st.sel);
    if (c) {
      why.append(h('b', null, `${nameOf(c.a)} runs into ${nameOf(c.b)}. `),
        `${c.from === c.to ? `At ${pc(c.from)}` : `From ${pc(c.from)} to ${pc(c.to)}`} of ${study.name}; the worst is at ${pc(c.worst.t)}: ${vol(c.worst.volume)} of solid in solid. The study is shown at that moment.`);
      return;
    }
    if (st.busy || !res) {
      why.append(`Running `, h('b', null, study.name), ` through ${st.total} positions: the design moves while it checks and goes back where it was after.`);
      return;
    }
    why.append('Ran ', h('b', null, study.name), ` through ${res.samples} positions. Parts that only touch (a bolt in its hole, a tube in its socket) are not crashes; a crash is solid running into solid.`);
    if (res.still.length) why.append(` ${res.still.length} ${plural(res.still.length, 'overlap')} between parts that never move against each other ${res.still.length === 1 ? 'is' : 'are'} left to FAB CHECK.`);
    // pairs the geometry engine stopped on (out of memory or stack): the check ran on without them
    const nw = res.notWorkedOut || [];
    if (nw.length) why.append(' ', h('b', null, nw.map((p) => `${nameOf(p.a)} and ${nameOf(p.b)}`).join(', ')), ` could not be worked out (the geometry engine stopped on ${nw.length === 1 ? 'that pair' : 'those pairs'}): check ${nw.length === 1 ? 'it' : 'them'} by eye.`);
    if (res.clearance > 0) why.append(` Close calls: parts that move against each other and come within ${app.fmtLen(res.clearance)} (the Clearance) without running into each other; parts that touch all the way (a pin in its bore) are a fit, not a close call.`);
    if (res.crashes.length || res.close?.length) why.append(' Click a row to see that moment; double-click to zoom to it.');
    if (res.cancelled) why.append(' The check was stopped before the end.');
  }

  function render() {
    summary.innerHTML = '';
    table.classList.toggle('fab-busy', st.busy);
    if (st.busy) {
      summary.append(h('span', null, h('span', { class: 'jd-dot busy' }), `Checking ${study.name}… `, h('b', null, String(st.done)), ` of ${st.total} positions`));
    } else if (st.res) {
      const r = st.res;
      summary.append(
        h('span', null, h('b', null, String(r.crashes.length)), ` ${crashes(r.crashes.length)}`),
        ...(r.clearance > 0 ? [h('span', null, h('b', null, String(r.close.length)), ` close ${r.close.length === 1 ? 'call' : 'calls'}`)] : []),
        h('span', null, h('b', null, String(r.parts)), ` ${plural(r.parts, 'part')}`),
        h('span', null, h('b', null, String(r.samples)), ` ${plural(r.samples, 'position')} checked`));
    }
    if (!st.busy || !table.firstChild) {
      table.innerHTML = '';
      table.append(h('thead', null, h('tr', null, h('th', null, 'Parts'), h('th', null, 'When'), h('th', null, 'How much'))));
      const tb = h('tbody');
      const list = st.res?.crashes || [];
      // a pair it could not work out may still crash: "nothing runs into anything" would claim too much
      const none = st.res?.cancelled ? 'No crashes in the part checked.' : st.res?.notWorkedOut?.length ? 'No crashes among the pairs it could work out.' : 'No crashes — nothing runs into anything.';
      if (st.res && !list.length && !st.res.close?.length) tb.append(h('tr', { class: 'fab-none' }, h('td', { colspan: '3' }, none)));
      for (const c of list) {
        const tr = h('tr', { class: st.sel === keyOf(c) ? 'sel' : '', title: `${nameOf(c.a)} and ${nameOf(c.b)}` },
          h('td', null, Object.assign(iconEl('error', 'cl-ic fab-sev error'), { title: 'Crash' }), `${nameOf(c.a)} → ${nameOf(c.b)}`),
          h('td', null, whenText(c, study.name)),
          h('td', null, `${vol(c.worst.volume)} overlap`));
        tr.onclick = () => selectCrash(st.sel === keyOf(c) ? null : c, tr);
        tr.ondblclick = async () => { if (st.sel !== keyOf(c)) await selectCrash(c, tr); zoomTo(c); };
        tb.append(tr);
      }
      for (const c of st.res?.close || []) {
        const tr = h('tr', { class: st.sel === keyOf(c) ? 'sel' : '', title: `${nameOf(c.a)} and ${nameOf(c.b)}` },
          h('td', null, Object.assign(iconEl('warn', 'cl-ic fab-sev warn'), { title: 'Close call' }), `${nameOf(c.a)} ↔ ${nameOf(c.b)}`),
          h('td', null, `closest at ${pc(c.t)} of ${study.name}`),
          h('td', null, gapText(c)));
        tr.onclick = () => selectCrash(st.sel === keyOf(c) ? null : c, tr);
        tr.ondblclick = async () => { if (st.sel !== keyOf(c)) await selectCrash(c, tr); zoomTo(c); };
        tb.append(tr);
      }
      table.append(tb);
    }
    renderWhy();
  }

  async function run() {
    if (st.busy) return;
    const cv = readClear();
    if (!Number.isFinite(cv)) { fClear.classList.add('bad'); toast('Clearance: a length from 0 to 24 in, e.g. 1/4 in', 'error'); return; }
    st.clearance = cv;
    if (app.prefs.crashClearance !== cv) { app.prefs.crashClearance = cv; app.savePrefs?.(); }
    fClear.value = app.fmtLen(cv);
    const block = app.sliders?.blocked();
    if (block) { toast(block.replace('to use the sliders', 'to run the crash check'), 'warn'); return; }
    mo.pause();
    app.live?.stopGlide();
    await app.live?.idle();
    st.busy = true;
    st.cancel = false;
    st.done = 0;
    st.sel = null;
    clearPin();
    app.setSelection([]);
    render();
    try {
      st.res = await runCrashCheck(app, study, {
        cancelled: () => st.cancel,
        clearance: st.clearance,
        onProgress: (d, n) => { st.done = d; st.total = n; if (current === handle) render(); },
      });
    } catch (e) {
      toast(`Crash check failed: ${e.message || e}`, 'error');
    }
    st.busy = false;
    // the study's Motion Chart shows the crashes and close calls of its last check
    if (st.res && !st.res.cancelled) { mo.lastCheck = { id: study.id, res: st.res }; app.emit('crashChecked', { id: study.id }); }
    if (current === handle) render();
  }

  async function exportCSV() {
    if (!st.res || st.busy) { toast('Wait for the check to finish', 'info'); return; }
    try {
      const path = await host.exportFile({ defaultName: `${app.doc.name} ${study.name} crash check.csv`, data: `\uFEFF${crashReportCSV(st.res, nameOf, (v) => app.fmtLen(v))}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Crash check saved: ${path}`, 'ok', 3000);
    } catch (e) { toast(`Could not save: ${e.message || e}`, 'error'); }
  }

  render();
  const opts = h('div', { class: 'cl-opts' }, h('label', null, 'Clearance'), fClear);
  const body = h('div', { class: 'cutlist crash' }, opts, summary, h('div', { class: 'cl-scroll' }, table), h('div', { class: 'cl-head' }, 'WHY'), why);
  // it points into the model: unless it was moved before, it opens low (just above the navigation bar), left of the
  // messages column, as FAB CHECK does
  const place = (el) => {
    const r0 = el.getBoundingClientRect();
    const navTop = app.ui?.navbar?.getBoundingClientRect().top || window.innerHeight;
    const toastLeft = window.innerWidth - 16 - Math.max(document.getElementById('toasts')?.offsetWidth || 0, 420) - 8;
    moveModal(el, r0.right > toastLeft ? Math.max(8 - r0.left, toastLeft - r0.right) : 0, Math.max(0, navTop - 12 - r0.bottom));
  };
  const m = modal({
    title: 'CRASH CHECK', body, width: 760, cls: 'crash-modal', place,
    buttons: [
      { label: 'Export CSV…', action: () => { exportCSV(); return false; } },
      { label: 'Re-check', action: () => { run(); return false; } },
      { label: 'Close', primary: true },
    ],
    onClose: () => { st.cancel = true; off(); clearPin(); if (current === handle) current = null; app.setSelection([]); },
  });
  m.el.parentElement.classList.add('nonmodal');
  // a command, a sketch or another design takes over the model: the check stops (the design is put back)
  const stop = () => { if (st.busy) st.cancel = true; };
  const offs = [app.on('command', stop), app.on('mode', stop), app.on('docLoaded', () => m.close())];
  const off = () => offs.forEach((f) => f());
  const handle = { close: m.close, el: m.el, result: () => st.res, busy: () => st.busy, run, select: (i) => selectCrash(st.res?.crashes[i] || null, table.querySelectorAll('tbody tr')[i]) };
  current = handle;
  await run();
  return handle;
}
