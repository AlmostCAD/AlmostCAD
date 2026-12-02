// FAB CHECK window (non-modal, like the bill of materials): what the shop can't make as drawn, part by part, errors
// first, with the rule behind each finding and where its numbers come from. Click a row to select its parts and pin the
// spot; double-click to zoom to it. Follows the model while open. Print / PDF… the report; Fab Package… the job folder.
import * as THREE from 'three';
import { h, modal, toast, iconEl, showMenu, moveModal } from './dom.js';
import { host } from '../io/host.js';
import { debounce } from '../core/events.js';
import { fabCheck, checkedBodies, bodyName } from '../fab/run.js';
import { fabReportHTML, groupByPart, machinesText } from '../fab/report.js';
import { ruleInfo, sourcesOf } from '../fab/rules.js';
import { exportFabPackage } from '../fab/package.js';
import { openPreferences } from './prefs.js';

let current = null;

const SEV_ICON = { error: 'error', warn: 'warning', info: 'info' };
const SEV_WORD = { error: 'Error', warn: 'Warning', info: 'Note' };
const plural = (n, w) => `${w}${n === 1 ? '' : 's'}`;

/** A check that a rebuild did not overtake (a rebuild during the check runs it again). */
async function checkNow(app) {
  for (let i = 0; i < 5; i++) {
    const r = await fabCheck(app);
    if (!r.stale) return r;
  }
  return null;
}

/** Open (or bring back) the fab check of the design as it stands. */
export async function openFabCheck(app) {
  if (current) current.close();
  if (!checkedBodies(app).length) { toast('Nothing to check yet — model some parts first', 'info'); return null; }
  toast('Checking the design…', 'info', 1500);
  let res;
  try {
    res = await checkNow(app);
  } catch (e) { toast(`Fab check failed: ${e.message || e}`, 'error'); return null; }
  if (!res) { toast('The design kept changing — try the fab check again', 'warn'); return null; }
  const st = { sel: null, pin: null, busy: false };
  const nameOf = (id) => res.names?.get(id) || bodyName(app, id);
  const summary = h('div', { class: 'cl-sum' });
  const table = h('table', { class: 'cl-table' });
  const why = h('div', { class: 'fab-why' });
  const notes = h('div', { class: 'fab-notes' });

  const clearPin = () => { st.pin?.remove(); st.pin = null; };
  function showPin(issue) {
    clearPin();
    if (!issue?.at) return;
    const el = h('div', { class: `fab-pin ${issue.sev}` }, '!');
    // on the finding's first body: pulled apart with it in an exploded view
    st.pin = app.vp.addLabel(el, issue.at, { dx: -8, dy: -8, bodyId: issue.bodies?.[0] ?? null });
  }

  function selectIssue(issue, tr) {
    st.sel = issue ? issue.key : null;
    for (const x of table.querySelectorAll('tr.sel')) x.classList.remove('sel');
    if (issue) tr?.classList.add('sel');
    app.setSelection(issue ? issue.bodies.filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })) : []);
    showPin(issue);
    renderWhy();
    app.vp.requestRender();
  }

  /** Zoom to a finding: around its pin (a quarter of the part's size, at least an inch), else its whole parts. */
  function zoomTo(issue) {
    // where the parts are shown (pulled apart in an exploded view)
    const shown = (id) => new THREE.Vector3(...app.vp.bodyOffset(id));
    const box = new THREE.Box3();
    for (const id of issue.bodies) {
      const b = res.bbox?.get(id);
      if (b) box.union(new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)).translate(shown(id)));
    }
    if (issue.at) {
      // a ball around the spot fills the view (fitting a box around it would show √3 times as much)
      const r = Math.max(1, box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() * 0.25);
      const at = new THREE.Vector3(...issue.at);
      if (issue.bodies?.length) at.add(shown(issue.bodies[0]));
      app.vp.nav.fitSphere(at, r);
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
    const issue = res.issues.find((i) => i.key === st.sel);
    if (!issue) {
      why.append(res.issues.length ? 'Pick a finding to see why it matters and where the numbers come from. Double-click it to zoom to it.' : 'No problems found — every check passed.');
      return;
    }
    const r = ruleInfo(issue.rule);
    if (!r) { why.append(issue.text); return; }
    why.append(h('b', null, `${r.title}. `), r.explain);
    if (r.basis) why.append(h('div', null, `Measured: ${r.basis}`));
    const src = sourcesOf(issue.rule);
    if (src.length) {
      const btn = h('button', { class: 'btn small', title: 'Where the numbers come from' }, `Sources (${src.length})`);
      btn.onclick = () => showMenu(src.map((s) => ({ label: `${s.publisher ? `${s.publisher} — ` : ''}${s.title}`.slice(0, 110), icon: 'link', action: () => host.openExternal(s.url).catch((err) => toast(err.message, 'error')) })), { anchor: btn });
      why.append(h('div', { class: 'fab-src' }, btn, r.verify ? h('span', null, 'Published sources disagree or rest on one source: confirm with your own tooling.') : null));
    }
  }

  function renderNotes() {
    notes.innerHTML = '';
    const mt = machinesText(res.summary, res.machines);
    const bits = [];
    if (res.summary.dieEstimated) bits.push('Press brake dies estimated at 8 x T until your V dies are entered.');
    if (mt.missing.length) bits.push(`Not checked until entered: ${mt.missing.join(', ')}.`);
    if (!bits.length) bits.push(`Shop: ${mt.line}.`);
    notes.append(h('span', null, bits.join(' ')),
      h('button', { class: 'btn small', onclick: () => openPreferences(app, 'Shop Machines') }, 'Shop Machines…'));
  }

  function render() {
    table.classList.remove('fab-busy');
    const s = res.summary;
    summary.innerHTML = '';
    if (st.busy) { summary.append(h('span', null, h('span', { class: 'jd-dot busy' }), 'Checking the design…')); return renderBusy(); }
    summary.append(...[
      h('span', null, h('b', null, String(s.errors)), ` ${plural(s.errors, 'error')}`),
      h('span', null, h('b', null, String(s.warnings)), ` ${plural(s.warnings, 'warning')}`),
      s.infos ? h('span', null, h('b', null, String(s.infos)), ` ${plural(s.infos, 'note')}`) : null,
      h('span', null, h('b', null, String(s.parts)), ` ${plural(s.parts, 'part')} checked`),
    ].filter(Boolean));
    table.innerHTML = '';
    table.append(h('thead', null, h('tr', null, h('th', null, 'Check'), h('th', null, 'What to fix'))));
    const tb = h('tbody');
    if (!res.issues.length) tb.append(h('tr', { class: 'fab-none' }, h('td', { colspan: '2' }, 'No problems found — every check passed.')));
    for (const g of groupByPart(res.issues, nameOf)) {
      tb.append(h('tr', { class: 'grp' }, h('td', { colspan: '2' }, `${g.name} (${g.issues.length})`)));
      for (const issue of g.issues) {
        const tr = h('tr', { class: st.sel === issue.key ? 'sel' : '', title: issue.bodies.map(nameOf).join(', ') },
          h('td', null, Object.assign(iconEl(SEV_ICON[issue.sev], `cl-ic fab-sev ${issue.sev}`), { title: SEV_WORD[issue.sev] }), issue.title),
          h('td', { class: 'fab-text' }, issue.text));
        tr.onclick = () => selectIssue(st.sel === issue.key ? null : issue, tr);
        tr.ondblclick = () => { if (st.sel !== issue.key) selectIssue(issue, tr); zoomTo(issue); };
        tb.append(tr);
      }
    }
    table.append(tb);
    renderWhy();
    renderNotes();
  }

  /** While the check runs again: the table keeps its rows, dimmed. */
  function renderBusy() {
    table.classList.add('fab-busy');
  }

  async function print() {
    try {
      const path = await host.printPdf({ html: fabReportHTML(res, { docName: app.doc.name, nameOf, machines: res.machines }), landscape: false, pageSize: 'Letter', defaultName: `${app.doc.name} fab check.pdf` });
      if (path) toast(`PDF saved: ${path}`, 'ok');
    } catch (e) { toast(`Print failed: ${e.message}`, 'error'); }
  }

  render();
  const body = h('div', { class: 'cutlist fab' }, summary, h('div', { class: 'cl-scroll' }, table), h('div', { class: 'cl-head' }, 'WHY'), why, notes);
  // it points into the model: unless it was moved before, it opens low (just above the navigation bar), so the upper
  // view stays free for the parts it marks, and left of the messages column (toasts show bottom right while it works)
  const place = (el) => {
    const r0 = el.getBoundingClientRect();
    const navTop = app.ui?.navbar?.getBoundingClientRect().top || window.innerHeight;
    const toastLeft = window.innerWidth - 16 - Math.max(document.getElementById('toasts')?.offsetWidth || 0, 420) - 8; // a toast is at most 420px wide
    moveModal(el, r0.right > toastLeft ? Math.max(8 - r0.left, toastLeft - r0.right) : 0, Math.max(0, navTop - 12 - r0.bottom));
  };
  const m = modal({
    title: 'FAB CHECK', body, width: 900, cls: 'fab-modal', place,
    buttons: [
      { label: 'Re-check', action: () => { recheck(); return false; } },
      { label: 'Fab Package…', action: () => { exportFabPackage(app, { result: res }); return false; } },
      { label: 'Print / PDF…', action: () => { print(); return false; } },
      { label: 'Close', primary: true },
    ],
    onClose: () => { off(); clearPin(); if (current === handle) current = null; app.setSelection([]); },
  });
  m.el.parentElement.classList.add('nonmodal');
  // follow the model: check again a moment after the last rebuild (a slider drag rebuilds every frame)
  let seq = 0;
  const refresh = debounce(async () => {
    const my = ++seq;
    let r;
    try { r = await checkNow(app); } catch (e) { r = null; toast(`Fab check failed: ${e.message || e}`, 'error'); }
    if (my !== seq || current !== handle) return;
    if (!r) { if (st.busy) { st.busy = false; render(); } return; }
    if (!checkedBodies(app).length) { m.close(); return; }
    res = r;
    st.busy = false;
    const still = res.issues.find((i) => i.key === st.sel);
    if (!still) { st.sel = null; clearPin(); } else showPin(still);
    render();
  }, 300);
  /** Re-check button: says so while it runs. */
  function recheck() {
    st.busy = true;
    render();
    refresh();
  }
  const offs = [app.on('regenerated', refresh), app.on('display', refresh), app.on('prefs', refresh)];
  const off = () => { offs.forEach((f) => f()); refresh.cancel(); };
  const handle = { close: m.close, el: m.el, result: () => res, refresh };
  current = handle;
  return handle;
}
