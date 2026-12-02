// CHECK > Pressure Drop (0.62.0): the window showing pressure.js's answer for the takeoff as built - each system (a box's
// discharge, a unit's or a riser's duct) with its farthest device and the loss to it, the pieces of that critical path,
// every device's loss and what its balancing damper takes up. Show Path picks the critical path's duct lines in the
// view; Save CSV writes every system's pieces and devices.
import { h, toast, modal } from '../ui/dom.js';
import { host } from '../io/host.js';
import { pressureDrop, inWgText } from './pressure.js';
import { itemKey } from './job.js';
import { setAir, setPressure } from './edit.js';
import { jobAir, airText } from './air.js';

const cfmText = (v) => `${Math.round(v).toLocaleString('en-US')} cfm`;
const n2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const n3 = (v) => (Math.round(v * 1000) / 1000).toFixed(3);
const ftText = (v) => `${v.toFixed(1)} ft`;
const SYS_WORD = { SA: 'Supply', RA: 'Return', EA: 'Exhaust', OA: 'Outside air' };

/** One system's name in the list: "Supply · VAV-1's discharge · 1,000 cfm · 0.06" w.g." */
export const systemText = (s) => `${SYS_WORD[s.sys] || s.sys} · ${s.source.label} · ${cfmText(s.cfm)} · ${inWgText(s.inWg)}`;

/** The rows of the CSV: every system's pieces and devices. */
export function pressureCsv(res) {
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = [['System', 'Source', 'Row', 'Piece or device', 'Size', 'CFM', 'FPM', 'Length (ft)', 'Friction (in. w.g. per 100 ft)', 'Friction loss (in. w.g.)', 'Fittings loss (in. w.g.)', 'Loss (in. w.g.)', 'Damper takes up (in. w.g.)', 'Critical path', 'Fitting', 'C', 'Where C comes from']];
  for (const s of res.systems) {
    const crit = new Set(s.path.map((p) => p));
    for (const p of s.pieces) {
      rows.push([SYS_WORD[s.sys] || s.sys, s.source.label, 'piece', p.run, p.size, Math.round(p.cfm), Math.round(p.fpm), p.ft.toFixed(1), n3(p.rate), n3(p.friction), n3(p.fittings), n3(p.inWg), '', crit.has(p) ? 'yes' : '', '', '', '']);
      for (const f of p.fits || []) rows.push([SYS_WORD[s.sys] || s.sys, s.source.label, 'fitting', p.run, p.size, '', '', '', '', '', n3(f.inWg), '', '', crit.has(p) ? 'yes' : '', f.what, n3(f.c), `${f.source.label}${f.source.verify ? ' (verify)' : ''}`]);
    }
    for (const d of s.devices) rows.push([SYS_WORD[s.sys] || s.sys, s.source.label, 'device', d.label, '', Math.round(d.cfm), '', '', '', '', '', n3(d.inWg), n3(d.damperInWg), d.tag === s.critical ? 'yes' : '', '', '', '']);
  }
  return rows.map((r) => r.map(q).join(',')).join('\r\n');
}

const FIT_TIP = 'Formulas: each fitting\'s loss coefficient worked out from its own size, turn and flow (a calculated figure, verify). Rounded values: the one figure a kind of fitting always had, as Pressure Drop gave before 0.104.0.';
const numText = (v) => (Number.isFinite(v) ? String(v) : '');
const numOf = (t) => { const x = String(t).trim(); if (x === '') return null; const v = Number(x.replace(/,/g, '')); return Number.isFinite(v) ? v : NaN; };

/** CHECK > Pressure Drop. */
export function openPressureDrop(ws) {
  if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
  let res = pressureDrop(ws.job, { standards: ws.std || {} });
  if (!res.systems.length) {
    toast(res.loose.length ? `No duct line here starts at a box's discharge, a unit or a riser, so no system has a start to measure from (air devices on duct from nowhere: ${res.loose.slice(0, 6).join(', ')}${res.loose.length > 6 ? '…' : ''})` : 'No system to measure: the takeoff has no air devices with air on duct from a box, a unit or a riser', 'info', 6000);
    return null;
  }
  const pick = h('select', { class: 'inp' });
  const fill = (keep) => { pick.replaceChildren(...res.systems.map((s, i) => h('option', { value: String(i) }, systemText(s)))); pick.value = keep < res.systems.length ? String(keep) : '0'; };
  fill(0);
  const a0 = ws.job.air || {};
  const fAlt = h('input', { class: 'inp', value: numText(a0.altitudeFt), placeholder: '0 (sea level)', spellcheck: 'false', 'aria-label': 'Altitude (ft)' });
  const fTemp = h('input', { class: 'inp', value: numText(a0.tempF), placeholder: '68 (standard)', spellcheck: 'false', 'aria-label': 'Temperature (°F)' });
  const fFit = h('select', { class: 'inp', title: FIT_TIP }, [['formulas', 'Formulas (verify)'], ['rounded', 'Rounded values']].map(([k, t]) => h('option', { value: k }, t)));
  fFit.value = res.fittings;
  const airHint = h('div', { class: 'sl-hint' });
  const summary = h('div', { class: 'sl-hint' });
  const wrap = h('div', { class: 'ptable-wrap', style: { width: 'auto' } });
  const note = h('div', { class: 'sl-hint' });
  const show = () => {
    const s = res.systems[+pick.value];
    const crit = s.devices.find((d) => d.tag === s.critical);
    const fr = s.path.reduce((a, p) => a + p.friction, 0), ft = s.path.reduce((a, p) => a + p.fittings, 0);
    const air = jobAir(ws.job);
    airHint.textContent = air.standard ? `${airText(air)}. Type an altitude or a temperature to change it: the density and the viscosity follow (verify).` : `${airText(air)}. Blank is standard air, sea level and 68°F (verify).`;
    summary.textContent = `The farthest is ${crit?.label || s.critical}: ${inWgText(s.inWg)} from ${s.source.label} (${n2(fr)} in the duct's friction, ${n2(ft)} in its fittings). ${s.source.kind === 'box' ? 'The box' : 'The fan'} has to make that up, plus the device's own loss from its schedule.${s.unsized.length ? ` Lines with no size count nothing: ${[...new Set(s.unsized)].join(', ')}.` : ''}`;
    const fitRows = [];
    for (const p of s.path) for (const f of p.fits || []) fitRows.push(h('tr', null, h('td', null, p.run), h('td', null, f.what), h('td', null, n2(f.c)), h('td', { colspan: '3', title: f.source.method || '' }, `${f.source.label}${f.source.verify ? ' (verify)' : ''}`), h('td', null, n3(f.inWg))));
    const table = h('table', { class: 'ptable' },
      h('tr', null, ...['Critical path', 'Size', 'CFM', 'FPM', 'Length', 'Friction / 100 ft', 'Loss'].map((t) => h('th', null, t))),
      ...s.path.map((p) => h('tr', null, h('td', null, `${p.run}${p.flex && !/flex/i.test(p.run) ? ' (flex)' : ''}`), h('td', null, p.size), h('td', null, Math.round(p.cfm).toLocaleString('en-US')), h('td', null, Math.round(p.fpm).toLocaleString('en-US')), h('td', null, ftText(p.ft)), h('td', null, n3(p.rate)), h('td', { title: `Friction ${n3(p.friction)}, fittings ${n3(p.fittings)}` }, n3(p.inWg)))),
      h('tr', { class: 'grp' }, h('td', { colspan: '6' }, 'Total to the farthest device'), h('td', null, n3(s.inWg))),
      ...(fitRows.length ? [h('tr', null, h('th', null, 'Fittings on the path'), h('th', null, 'Fitting'), h('th', null, 'C'), h('th', { colspan: '3' }, 'Where C comes from'), h('th', null, 'Loss')), ...fitRows] : []),
      h('tr', null, ...['Air device', 'Path', 'CFM', '', '', 'Damper takes up', 'Loss'].map((t) => h('th', null, t))),
      ...s.devices.map((d) => h('tr', null, h('td', null, d.label), h('td', { title: d.path.join(' → ') }, d.path.join(' → ')), h('td', null, Math.round(d.cfm).toLocaleString('en-US')), h('td'), h('td'), h('td', null, d.tag === s.critical ? '—' : n3(d.damperInWg)), h('td', null, n3(d.inWg)))));
    wrap.replaceChildren(table);
    note.textContent = res.fittings === 'formulas'
      ? 'In inches of water. Friction by the ASHRAE duct design method (galvanized duct, a lined duct over its liner\'s face; flex as rough duct). Fittings by a loss coefficient C times the velocity pressure, worked out from each fitting\'s own size, turn and flow; a fitting you typed (a tap, a collar, a round elbow) takes its rounded figure. Every coefficient is a calculated figure, not a fitting table: verify them. Not in: the boxes\', coils\', filters\' and devices\' own losses.'
      : 'In inches of water. Friction by the ASHRAE duct design method (galvanized duct; flex as rough duct). Fittings by loss coefficients times the velocity pressure: a 90° elbow 0.25 (round 0.20), the tee a line leaves 0.10 as the run and 0.80 as the branch, a size change 0.15 — typical round figures, not a fitting table. Not in: the boxes\', coils\', filters\' and devices\' own losses.';
  };
  // (an Air or Fittings change is one undo step on the takeoff; the window works out again)
  const redo = (label, fn) => {
    const keep = +pick.value;
    if (!ws.mod.apply(label, fn)) return false;
    res = pressureDrop(ws.job, { standards: ws.std || {} });
    if (!res.systems.length) return false;
    fill(keep); show();
    return true;
  };
  const airChange = (field, key, what) => () => {
    const v = numOf(field.value);
    const was = ws.job.air?.[key];
    if (v === (Number.isFinite(was) ? was : null)) return;
    if (Number.isNaN(v)) { field.classList.add('bad'); toast(`${what}: a number, or blank for standard air`, 'error'); return; }
    field.classList.remove('bad');
    if (!redo(v == null ? `${what} cleared` : `${what} ${v}`, (j) => setAir(j, { [key]: v }))) field.classList.add('bad');
  };
  fAlt.addEventListener('change', airChange(fAlt, 'altitudeFt', 'Altitude'));
  fTemp.addEventListener('change', airChange(fTemp, 'tempF', 'Air temperature'));
  fFit.addEventListener('change', () => { redo(`Pressure Drop fittings: ${fFit.value === 'formulas' ? 'formulas' : 'rounded values'}`, (j) => setPressure(j, { fittings: fFit.value })); });
  pick.addEventListener('change', show);
  show();
  const loose = res.loose.length ? h('div', { class: 'sl-hint' }, `On duct from no box, unit or riser the takeoff names, so not measured: ${res.loose.slice(0, 12).join(', ')}${res.loose.length > 12 ? ` and ${res.loose.length - 12} more` : ''}.`) : null;
  return modal({
    title: 'PRESSURE DROP', width: 880,
    body: h('div', { class: 'tk-dlg' },
      h('div', { class: 'drow', title: 'Each system from where its air comes in: a box\'s discharge, a unit, a riser' }, h('label', null, 'System'), pick),
      h('div', { class: 'drow', title: 'How high the job is above sea level: thinner air, less pressure per fpm. Blank = sea level' }, h('label', null, 'Altitude (ft)'), fAlt),
      h('div', { class: 'drow', title: 'The temperature of the air in the duct. Blank = 68°F' }, h('label', null, 'Temperature (°F)'), fTemp),
      airHint,
      h('div', { class: 'drow', title: FIT_TIP }, h('label', null, 'Fittings'), fFit),
      summary, wrap, loose, note),
    buttons: [
      { label: 'Show Path', action: () => {
        const s = res.systems[+pick.value];
        const crit = s.devices.find((d) => d.tag === s.critical);
        const keys = [...(crit?.path || []).map((id) => itemKey('run', id)), ...(crit?.kind === 'terminal' ? [itemKey('terminal', crit.tag)] : crit?.kind === 'vav' ? [itemKey('vav', crit.tag)] : [])];
        ws.pickKeys(keys);
        toast(`${s.source.label} to ${crit?.label || s.critical}: ${inWgText(s.inWg)}`, 'info', 3000);
      } },
      { label: 'Save CSV…', action: async () => {
        try {
          const path = await host.exportFile({ defaultName: `${ws.fileStem()} pressure drop.csv`, data: `﻿${pressureCsv(res)}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
          if (path) toast(`Pressure drop saved: ${path}`, 'ok');
        } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
        return false;
      } },
      { label: 'Close', primary: true },
    ],
  });
}
