// DUCT FITTINGS window: every duct fitting of the model as JDuctCAM takeoff rows (mark, fitting, size, connectors,
// seam, gauge, material, qty, weight), the job number, and the JDuctCAM hand-off: flat patterns of a row, a nest
// preview of the whole job, GENERATE JOB (cut programs, DXF, labels written by JDuctCAM) and Save Job File.
import { h, modal, toast, iconEl } from './dom.js';
import { host } from '../io/host.js';
import { isWeb } from '../core/web.js';
import { FITTINGS, connLabel, seamLabel, materialLabel, densityOf, gaugeT } from '../duct/catalog.js';
import { FAB_LABEL, fabLookup } from '../duct/fabNumbers.js';
import { ductFittings, buildJob, jdStatus, jdLaunch, jdPreview, jdGenerate } from '../duct/jductcam.js';
import { openDuctFlats } from './ductFlats.js';

let current = null;

/** Weight (lb) and sheet area (sq ft) of each duct body from the modelled metal. */
async function weights(app, rows) {
  const out = new Map();
  for (const r of rows) {
    if (!r.o || !app.vp.bodies.has(r.bodyId)) continue;
    try {
      const mp = await app.kernel.call('massProps', { index: app.doc.marker - 1, bodyId: r.bodyId });
      const T = gaugeT(r.o.material, r.o.gauge);
      out.set(r.bodyId, { lb: mp.volume * densityOf(r.o.material), sf: mp.volume / T / 144 });
    } catch { /* body not built */ }
  }
  return out;
}

/** Nest preview drawing: one coil sheet (width x used length) with the placed pieces. */
function sheetSvg(sheet, coil) {
  const ns = 'http://www.w3.org/2000/svg';
  const len = Math.max(sheet.used_length || 0, ...sheet.placements.map((p) => p.bbox?.[2] || 0), 12);
  const w = 900, s = Math.min(w / len, 160 / coil);
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${(len * s + 2).toFixed(1)} ${(coil * s + 2).toFixed(1)}`);
  svg.classList.add('dl-sheet');
  svg.setAttribute('preserveAspectRatio', 'xMinYMid meet');
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('x', 1); bg.setAttribute('y', 1); bg.setAttribute('width', (len * s).toFixed(1)); bg.setAttribute('height', (coil * s).toFixed(1));
  bg.classList.add('dl-coil');
  svg.append(bg);
  for (const p of sheet.placements) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', `${p.pts.map((q, i) => `${i ? 'L' : 'M'}${(1 + q[0] * s).toFixed(2)} ${(1 + (coil - q[1]) * s).toFixed(2)}`).join(' ')} Z`);
    path.classList.add('dl-piece');
    const t = document.createElementNS(ns, 'title');
    t.textContent = `${p.item || ''} ${p.name}`;
    path.append(t);
    svg.append(path);
  }
  return svg;
}

export async function openDuctList(app) {
  if (current) current.close();
  const st0 = app.jductcam;
  const web = isWeb();
  const body = h('div', { class: 'duct-list' });
  const statusEl = h('div', { class: 'dl-status' });
  const jobInp = h('input', { class: 'inp dl-job', value: app.doc.data.ductJob?.number || '', placeholder: '0000', spellcheck: 'false' });
  jobInp.onchange = () => { app.doc.data.ductJob = { ...(app.doc.data.ductJob || {}), number: jobInp.value.trim() }; app.doc.touch('job'); };
  const table = h('table', { class: 'cl-table dl-table' });
  const nestEl = h('div', { class: 'dl-nest' });
  let rows = [];
  let sel = null;

  const renderStatus = (st) => {
    statusEl.innerHTML = '';
    if (!st) { statusEl.append(h('span', { class: 'jd-dot busy' }), h('span', null, 'Checking AlmostCAM…')); return; }
    if (st.running) {
      const lic = st.license?.status;
      statusEl.append(h('span', { class: 'jd-dot on' }), h('span', null, `AlmostCAM ${st.version} running`),
        h('span', { class: 'dl-sub' }, lic ? ` · license: ${lic}` : ''));
      if (st.profile?.neutral) statusEl.append(h('span', { class: 'dl-warn' }, ' · neutral shop standards (VERIFY before cutting)'));
    } else {
      statusEl.append(h('span', { class: 'jd-dot off' }), h('span', null, 'AlmostCAM is not running'),
        h('button', { class: 'btn small', onclick: async () => {
          renderStatus(null);
          try { renderStatus(await jdLaunch(app)); } catch (e) { toast(e.message, 'error', 6000); renderStatus(app.jductcam); }
        } }, iconEl('send-jductcam'), 'Start AlmostCAM'));
    }
  };

  async function renderTable() {
    rows = ductFittings(app);
    const wt = await weights(app, rows);
    table.innerHTML = '';
    table.append(h('thead', null, h('tr', null, ...['Mark', FAB_LABEL, 'Fitting', 'Size', 'Side A', 'Side B', 'Seam', 'Gauge', 'Material', 'Qty', 'Wt (lb)', 'Area (sf)']
      .map((t, i) => h('th', { class: i >= 9 ? 'n' : '' }, t)))));
    const tb = h('tbody');
    let lb = 0, sf = 0, n = 0;
    for (const r of rows) {
      const w = wt.get(r.bodyId);
      const q = r.o?.qty || 1;
      if (w) { lb += w.lb * q; sf += w.sf * q; }
      n += q;
      const def = FITTINGS[r.fit];
      const tr = h('tr', { class: `${sel === r.bodyId ? 'sel' : ''}${r.error || r.status === 'error' ? ' bad' : ''}`, title: r.error || r.message || r.item?.type || '' },
        h('td', null, r.name), h('td', { title: fabLookup(r.o?.fabNum)?.name || '' }, r.o?.fabNum ? String(r.o.fabNum) : ''), h('td', null, iconEl(def?.icon || r.icon || 'duct-straight', 'cl-ic'), def?.label || r.fitLabel || r.fit), h('td', null, r.size || '—'),
        h('td', null, r.o && def?.ends.includes('a') ? connLabel(r.o.endA) : '—'), h('td', null, r.o && def?.ends.includes('b') ? connLabel(r.o.endB) : '—'),
        h('td', null, r.o ? seamLabel(r.o.seam) : ''), h('td', null, r.o ? `${r.o.gauge} ga` : ''), h('td', null, r.o ? materialLabel(r.o.material) : ''),
        h('td', { class: 'n' }, String(q)), h('td', { class: 'n' }, w ? (w.lb * q).toFixed(1) : '—'), h('td', { class: 'n' }, w ? (w.sf * q).toFixed(1) : '—'));
      tr.onclick = () => {
        sel = sel === r.bodyId ? null : r.bodyId;
        for (const x of table.querySelectorAll('tr.sel')) x.classList.remove('sel');
        if (sel) tr.classList.add('sel');
        app.setSelection(sel && app.vp.bodies.has(sel) ? [{ kind: 'body', bodyId: sel }] : []);
        app.vp.requestRender();
      };
      tr.ondblclick = () => { m.close(); app.editFeature(r.bodyId); };
      tb.append(tr);
    }
    table.append(tb, h('tfoot', null, h('tr', null, h('td', { colspan: '9' }, `${rows.length} fitting${rows.length === 1 ? '' : 's'}`),
      h('td', { class: 'n' }, String(n)), h('td', { class: 'n' }, lb.toFixed(1)), h('td', { class: 'n' }, sf.toFixed(1)))));
  }

  async function previewNest() {
    nestEl.innerHTML = '';
    const st = await jdStatus(app);
    renderStatus(st);
    if (!st.running) { toast('Start AlmostCAM first', 'info'); return; }
    const { job, skipped } = buildJob(app);
    if (!job.items.length) { toast('No duct fittings AlmostCAM can cut', 'info'); return; }
    nestEl.append(h('div', { class: 'dl-sub' }, 'Nesting in AlmostCAM…'));
    try {
      const r = await jdPreview(app, job);
      nestEl.innerHTML = '';
      const sheets = r.sheets || [];
      nestEl.append(h('div', { class: 'dl-nest-head' }, `NEST PREVIEW — ${sheets.length} sheet${sheets.length === 1 ? '' : 's'} on the ${r.coil_width}" coil · ${r.weight_lb ?? '—'} lb`,
        skipped.length ? h('span', { class: 'dl-warn' }, ` · not cut by this AlmostCAM: ${skipped.join(', ')}`) : null));
      for (const s of sheets) {
        nestEl.append(h('div', { class: 'dl-sheet-row' }, h('div', { class: 'dl-sub' }, `Sheet ${s.index + 1} · ${s.used_length}" used · ${s.utilisation}% utilisation · ${s.placements.length} pieces`),
          sheetSvg(s, r.coil_width || 60)));
      }
      for (const n of r.notes || []) nestEl.append(h('div', { class: 'fc-warn' }, iconEl('warning'), h('span', null, String(n))));
      if (r.license_blocked) nestEl.append(h('div', { class: 'dl-sub' }, 'Cut programs are withheld without an AlmostCAM license; the nest is shown.'));
    } catch (e) {
      nestEl.innerHTML = '';
      nestEl.append(h('div', { class: 'fc-err' }, iconEl('error'), h('span', null, `AlmostCAM: ${e.message}`)));
    }
  }

  async function generate() {
    const st = await jdStatus(app);
    renderStatus(st);
    if (!st.running) { toast('Start AlmostCAM first', 'info'); return; }
    const { job, skipped } = buildJob(app);
    if (!job.items.length) { toast('No duct fittings AlmostCAM can cut', 'info'); return; }
    try {
      const r = await jdGenerate(app, job);
      const files = r.files || [];
      toast(`AlmostCAM wrote ${files.length} file${files.length === 1 ? '' : 's'} to ${r.out_dir}${skipped.length ? ` (skipped ${skipped.join(', ')})` : ''}`, 'ok', 8000);
      if (r.out_dir && host.isDesktop) host.showItemInFolder(files[0] ? `${r.out_dir}${r.out_dir.includes('\\') ? '\\' : '/'}${files[0].name}` : r.out_dir).catch(() => {});
    } catch (e) { toast(`AlmostCAM: ${e.message}`, 'error', 8000); }
  }

  async function saveJob() {
    const { job, skipped } = buildJob(app);
    if (!job.items.length) { toast('No duct fittings to save', 'info'); return; }
    try {
      const path = await host.exportFile({ defaultName: `${job.job}-job.json`, data: `${JSON.stringify(job, null, 2)}\n`, filters: [{ name: 'AlmostCAM job (*.json)', extensions: ['json'] }] });
      if (path) toast(`AlmostCAM job saved: ${path}${skipped.length ? ` (skipped ${skipped.join(', ')})` : ''}`, 'ok', 6000);
    } catch (e) { toast(`Save failed: ${e.message}`, 'error'); }
  }

  body.append(
    h('div', { class: 'dl-top' }, h('label', null, 'Job #'), jobInp, web ? null : statusEl),
    h('div', { class: 'cl-scroll' }, table),
    web ? null : nestEl);
  if (!web) renderStatus(st0 || null);
  await renderTable();
  const m = modal({
    title: 'DUCT FITTINGS', body, width: 1000, cls: 'duct-list-modal',
    // (the web version: the list only - AlmostCAM's flat patterns, nest, Generate and its job file are the desktop suite's)
    buttons: [
      ...(web ? [] : [
        { label: 'Flat Patterns…', action: () => { const id = sel || rows[0]?.bodyId; if (id) openDuctFlats(app, id); return false; } },
        { label: 'Preview Nest', action: () => { previewNest(); return false; } },
        { label: 'Generate in AlmostCAM', action: () => { generate(); return false; } },
        { label: 'Save Job File…', action: () => { saveJob(); return false; } },
      ]),
      { label: 'Close', primary: true },
    ],
    onClose: () => { off(); if (current === handle) current = null; },
  });
  m.el.parentElement.classList.add('nonmodal');
  const off = app.on('regenerated', () => { renderTable(); });
  const handle = { close: m.close, el: m.el };
  current = handle;
  if (!web) jdStatus(app).then(renderStatus);
  return handle;
}
