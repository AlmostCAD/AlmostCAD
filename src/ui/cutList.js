// CUT LIST window (non-modal, like a weldment cut list): frame members and plates grouped into items, click an item
// to select its bodies, stock to order (stick length + kerf, remembered as shop settings), CSV export and print/PDF.
import { h, modal, toast, iconEl } from './dom.js';
import { host } from '../io/host.js';
import { groupCutList, stockPlan, cutListCSV, cutListHTML, familyIcon, FRAME_STANDARDS } from '../frames/cutlist.js';
import { formatLength } from '../core/units.js';

let current = null;

const DENOM = FRAME_STANDARDS.lengthDenom || 16;
const feetIn = (v) => formatLength(v, { format: 'architectural', denom: DENOM });

/** Open (or bring back) the cut list for the current model state. */
export async function openCutList(app) {
  if (current) current.close();
  const rows = await app.refreshCutList();
  if (!rows.length) { toast('No frame members yet — place some with Insert Frame on the STEEL tab', 'info'); return null; }
  const std = FRAME_STANDARDS.stock;
  const st = { stick: app.prefs.frameStick ?? std.stickLength, kerf: app.prefs.frameKerf ?? std.kerf, sel: null };
  const fmt = (v) => app.fmtLen(v, { denom: DENOM });
  let data = groupCutList(rows, { denom: DENOM });

  const summary = h('div', { class: 'cl-sum' });
  const table = h('table', { class: 'cl-table' });
  const stockTable = h('table', { class: 'cl-table cl-stock' });

  // stock settings: stick length (common mill lengths or any length) + kerf
  const stickSel = h('select', { class: 'inp' },
    std.stickLengths.map((L) => h('option', { value: String(L) }, feetIn(L))), h('option', { value: 'custom' }, 'Other…'));
  const stickInp = h('input', { class: 'inp cl-len', spellcheck: 'false' });
  const kerfInp = h('input', { class: 'inp cl-len', spellcheck: 'false', value: app.fmtLen(st.kerf, { denom: 64 }) });
  const syncStick = () => {
    const known = std.stickLengths.some((L) => Math.abs(L - st.stick) < 1e-6);
    stickSel.value = known ? String(std.stickLengths.find((L) => Math.abs(L - st.stick) < 1e-6)) : 'custom';
    stickInp.style.display = known ? 'none' : '';
    if (!known && document.activeElement !== stickInp) stickInp.value = feetIn(st.stick);
  };
  const evalLen = (inp) => { try { const v = app.doc.evalExpr(inp.value || '0', 'length'); inp.classList.toggle('bad', !(v >= 0)); return v; } catch { inp.classList.add('bad'); return NaN; } };
  const saveStock = () => { app.prefs.frameStick = st.stick; app.prefs.frameKerf = st.kerf; app.savePrefs(); };
  stickSel.onchange = () => {
    if (stickSel.value === 'custom') { stickInp.style.display = ''; stickInp.value = feetIn(st.stick); stickInp.focus(); stickInp.select(); return; }
    st.stick = +stickSel.value; saveStock(); syncStick(); renderStock();
  };
  stickInp.oninput = () => { const v = evalLen(stickInp); if (v > 0) { st.stick = v; saveStock(); renderStock(); } };
  kerfInp.oninput = () => { const v = evalLen(kerfInp); if (v >= 0) { st.kerf = v; saveStock(); renderStock(); } };

  function selectItem(it, tr) {
    st.sel = it ? it.item : null;
    for (const r of table.querySelectorAll('tr.sel')) r.classList.remove('sel');
    if (it) tr?.classList.add('sel');
    app.setSelection(it ? it.bodyIds.filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })) : []);
    app.vp.requestRender();
  }

  function renderTable() {
    const t = data.totals;
    summary.innerHTML = '';
    summary.append(
      h('span', null, h('b', null, String(t.members)), ` member${t.members === 1 ? '' : 's'}`),
      h('span', null, h('b', null, String(t.plates)), ` plate${t.plates === 1 ? '' : 's'}`),
      h('span', null, h('b', null, feetIn(t.memberLength)), ' of section'),
      h('span', null, h('b', null, `${t.weight.toFixed(1)} lb`), ' total'));
    table.innerHTML = '';
    table.append(h('thead', null, h('tr', null,
      h('th', { class: 'n' }, 'Item'), h('th', { class: 'n' }, 'Qty'), h('th', null, 'Description'), h('th', { class: 'n' }, 'Length'),
      h('th', { class: 'n' }, 'End 1'), h('th', { class: 'n' }, 'End 2'), h('th', { class: 'n' }, 'Wt ea (lb)'), h('th', { class: 'n' }, 'Total (lb)'))));
    const tb = h('tbody');
    for (const it of data.items) {
      const ang = (a) => (it.kind !== 'member' ? '' : a ? `${a.toFixed(1)}°` : 'Square');
      const tr = h('tr', { class: `${it.kind}${st.sel === it.item ? ' sel' : ''}`, title: it.names.join(', ') },
        h('td', { class: 'n' }, String(it.item)), h('td', { class: 'n' }, String(it.qty)),
        h('td', null, iconEl(it.kind === 'member' ? familyIcon(it.family) : familyIcon(null, /gusset/.test(it.label) ? 'gusset' : 'plate'), 'cl-ic'), it.label),
        h('td', { class: 'n' }, it.kind === 'member' ? fmt(it.length) : `${fmt(it.width)} × ${fmt(it.length)}`),
        h('td', { class: 'n' }, ang(it.angle0)), h('td', { class: 'n' }, ang(it.angle1)),
        h('td', { class: 'n' }, it.wEach.toFixed(1)), h('td', { class: 'n' }, it.wTotal.toFixed(1)));
      tr.onclick = () => selectItem(st.sel === it.item ? null : it, tr);
      tb.append(tr);
    }
    table.append(tb, h('tfoot', null, h('tr', null, h('td'), h('td', { class: 'n' }, String(t.pieces)), h('td', { colspan: '5' }, 'Total'), h('td', { class: 'n' }, t.weight.toFixed(1)))));
  }

  function renderStock() {
    const plan = stockPlan(data.items, { stick: st.stick, kerf: st.kerf });
    stockTable.innerHTML = '';
    if (!plan.length) return;
    stockTable.append(h('thead', null, h('tr', null, h('th', null, 'Section'), h('th', { class: 'n' }, 'Pieces'), h('th', { class: 'n' }, 'Total length'),
      h('th', { class: 'n' }, 'Sticks'), h('th', { class: 'n' }, 'Drop'), h('th', { class: 'n' }, 'Weight (lb)'))));
    const tb = h('tbody');
    for (const s of plan) {
      const layout = s.layout.map((x, i) => `Stick ${i + 1}: ${x.cuts.map((L) => fmt(L)).join(' + ')}  (drop ${fmt(x.drop)})`).join('\n');
      tb.append(h('tr', { title: layout },
        h('td', null, s.label), h('td', { class: 'n' }, String(s.pieces)), h('td', { class: 'n' }, feetIn(s.total)),
        h('td', { class: 'n' }, String(s.sticks), s.long.length ? h('span', { class: 'cl-warn', title: `Longer than the stock: ${s.long.map((L) => fmt(L)).join(', ')}` }, ` +${s.long.length} over length`) : null),
        h('td', { class: 'n' }, feetIn(s.drop)), h('td', { class: 'n' }, s.weight.toFixed(1))));
    }
    stockTable.append(tb);
  }

  const opts = () => ({ docName: app.doc.name, stick: st.stick, kerf: st.kerf, denom: DENOM });
  async function exportCSV() {
    try {
      // leading BOM so Excel reads the CSV as UTF-8 (degree signs in the end cuts)
      const path = await host.exportFile({ defaultName: `${app.doc.name} cut list.csv`, data: `\uFEFF${cutListCSV(data, opts())}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Cut list saved: ${path}`, 'ok');
    } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
  }
  async function print() {
    try {
      const path = await host.printPdf({ html: cutListHTML(data, opts()), landscape: true, pageSize: 'Letter', defaultName: `${app.doc.name} cut list.pdf` });
      if (path) toast(`PDF saved: ${path}`, 'ok');
    } catch (e) { toast(`Print failed: ${e.message}`, 'error'); }
  }

  const body = h('div', { class: 'cutlist' },
    summary,
    h('div', { class: 'cl-scroll' }, table),
    h('div', { class: 'cl-head' }, 'STOCK',
      h('span', { class: 'cl-opts' }, h('label', null, 'Stick'), stickSel, stickInp, h('label', null, 'Kerf'), kerfInp),
      FRAME_STANDARDS.verify ? h('span', { class: 'cl-sub', title: 'Neutral defaults — set your shop stock lengths and saw kerf; they are remembered.' }, 'shop settings') : null),
    stockTable);
  syncStick();
  renderTable();
  renderStock();

  const m = modal({
    title: 'CUT LIST', body, width: 760, cls: 'cutlist-modal',
    buttons: [
      { label: 'Export CSV…', action: () => { exportCSV(); return false; } },
      { label: 'Print / PDF…', action: () => { print(); return false; } },
      { label: 'Close', primary: true },
    ],
    onClose: () => { off(); if (current === handle) current = null; app.setSelection([]); },
  });
  m.el.parentElement.classList.add('nonmodal');
  const off = app.on('cutlist', (r) => {
    if (!r.length) { m.close(); return; }
    data = groupCutList(r, { denom: DENOM });
    if (st.sel && !data.items.some((it) => it.item === st.sel)) st.sel = null;
    renderTable(); renderStock();
  });
  const handle = { close: m.close, el: m.el, data: () => data };
  current = handle;
  return handle;
}
