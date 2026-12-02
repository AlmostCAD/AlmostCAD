// BILL OF MATERIALS window (non-modal, like the cut list): every part of the design in sections — framing, duct, sheet
// metal, hardware, other bodies — with quantities and weights. Click a row to select its bodies; CSV export and
// print / PDF. Follows the model while it is open.
import { h, modal, toast, iconEl } from './dom.js';
import { host } from '../io/host.js';
import { billOfMaterials, bomCSV, bomHTML, fmtWeight } from '../parts/bom.js';
import { debounce } from '../core/events.js';

let current = null;


/** Open (or bring back) the bill of materials for the current model state. */
export async function openBOM(app) {
  if (current) current.close();
  let data = await billOfMaterials(app);
  if (!data.totals.items) { toast('Nothing to list yet — model some parts, frames, duct or hardware first', 'info'); return null; }
  const st = { sel: null };
  const summary = h('div', { class: 'cl-sum' });
  const table = h('table', { class: 'cl-table' });

  function selectItem(r, tr) {
    st.sel = r ? r.item : null;
    for (const x of table.querySelectorAll('tr.sel')) x.classList.remove('sel');
    if (r) tr?.classList.add('sel');
    app.setSelection(r ? r.bodyIds.filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })) : []);
    app.vp.requestRender();
  }

  function render() {
    const t = data.totals;
    const count = (k) => data.sections.find((s) => s.key === k)?.rows.reduce((a, r) => a + r.qty, 0) || 0;
    summary.innerHTML = '';
    summary.append(...[
      h('span', null, h('b', null, String(t.items)), ` item${t.items === 1 ? '' : 's'}`),
      h('span', null, h('b', null, String(t.pieces)), ` piece${t.pieces === 1 ? '' : 's'}`),
      count('hardware') ? h('span', null, h('b', null, String(count('hardware'))), ' hardware') : null,
      h('span', null, h('b', null, `${fmtWeight(t.weight)} lb`), ' total'),
    ].filter(Boolean));
    table.innerHTML = '';
    table.append(h('thead', null, h('tr', null,
      h('th', { class: 'n' }, 'Item'), h('th', { class: 'n' }, 'Qty'), h('th', null, 'Description'), h('th', null, 'Detail'),
      h('th', null, 'Material'), h('th', { class: 'n' }, 'Wt ea (lb)'), h('th', { class: 'n' }, 'Total (lb)'))));
    const tb = h('tbody');
    for (const s of data.sections) {
      tb.append(h('tr', { class: 'grp' }, h('td', { colspan: '7' }, `${s.label} (${s.rows.length})`)));
      for (const r of s.rows) {
        const tr = h('tr', { class: st.sel === r.item ? 'sel' : '', title: r.bodyIds.map((id) => app.doc.bodyState(id).name || id).join(', ') },
          h('td', { class: 'n' }, String(r.item)), h('td', { class: 'n' }, String(r.qty)),
          h('td', null, iconEl(r.icon, 'cl-ic'), r.desc), h('td', null, r.detail), h('td', null, r.material),
          h('td', { class: 'n' }, fmtWeight(r.wEach)), h('td', { class: 'n' }, fmtWeight(r.wTotal)));
        tr.onclick = () => selectItem(st.sel === r.item ? null : r, tr);
        tb.append(tr);
      }
    }
    table.append(tb, h('tfoot', null, h('tr', null, h('td'), h('td', { class: 'n' }, String(t.pieces)), h('td', { colspan: '4' }, 'Total'), h('td', { class: 'n' }, fmtWeight(t.weight)))));
  }

  async function exportCSV() {
    try {
      // leading BOM so Excel reads the CSV as UTF-8 (the × in sizes)
      const path = await host.exportFile({ defaultName: `${app.doc.name} BOM.csv`, data: `\uFEFF${bomCSV(data, { docName: app.doc.name })}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Bill of materials saved: ${path}`, 'ok');
    } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
  }
  async function print() {
    try {
      const path = await host.printPdf({ html: bomHTML(data, { docName: app.doc.name }), landscape: true, pageSize: 'Letter', defaultName: `${app.doc.name} BOM.pdf` });
      if (path) toast(`PDF saved: ${path}`, 'ok');
    } catch (e) { toast(`Print failed: ${e.message}`, 'error'); }
  }

  render();
  const body = h('div', { class: 'cutlist bom' }, summary, h('div', { class: 'cl-scroll' }, table));
  const m = modal({
    title: 'BILL OF MATERIALS', body, width: 960, cls: 'bom-modal',
    buttons: [
      { label: 'Export CSV…', action: () => { exportCSV(); return false; } },
      { label: 'Print / PDF…', action: () => { print(); return false; } },
      { label: 'Close', primary: true },
    ],
    onClose: () => { off(); if (current === handle) current = null; app.setSelection([]); },
  });
  m.el.parentElement.classList.add('nonmodal');
  // follow the model: rebuild a moment after the last regeneration (a slider drag regenerates every frame)
  let seq = 0;
  const refresh = debounce(async () => {
    const my = ++seq;
    const d = await billOfMaterials(app);
    if (my !== seq || current !== handle) return;
    if (!d.totals.items) { m.close(); return; }
    data = d;
    if (st.sel && !data.sections.some((s) => s.rows.some((r) => r.item === st.sel))) st.sel = null;
    render();
  }, 300);
  // a rebuild, and renames / visibility (names in the rows and tooltips)
  const offRegen = app.on('regenerated', refresh);
  const offDisplay = app.on('display', refresh);
  const off = () => { offRegen(); offDisplay(); refresh.cancel(); };
  const handle = { close: m.close, el: m.el, data: () => data };
  current = handle;
  return handle;
}
