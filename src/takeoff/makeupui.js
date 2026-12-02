// CHECK > AIR > Make-Up Air (0.104.0): the window showing makeup.js's answer for the takeoff as built - each zone (a group of
// rooms the person made) with its exhaust, its make-up air, what the make-up should be and what is left over or short, and
// what it takes to heat the make-up air. Add Zone, Edit Zone and Delete Zone change the zones (one undo step each); the
// winter outdoor and indoor temperatures are the job's, typed here. Save CSV writes the table.
import { h, toast, modal } from '../ui/dom.js';
import { host } from '../io/host.js';
import { setAir, setZone, deleteZone } from './edit.js';
import { makeupAir, MAKEUP_SOURCES } from './makeup.js';

const cfmText = (v) => `${Math.round(v).toLocaleString('en-US')} cfm`;
const cfmNum = (v) => Math.round(v).toLocaleString('en-US');
const mbh = (v) => (v == null ? '—' : (v / 1000).toFixed(1));
const numText = (v) => (Number.isFinite(v) ? String(v) : '');
const numOf = (t) => { const x = String(t).trim(); if (x === '') return null; const v = Number(x.replace(/,/g, '')); return Number.isFinite(v) ? v : NaN; };
const STATUS = { ok: 'Within the band', short: 'Short', over: 'Over', none: 'No make-up air', empty: 'No air counted' };

/** The rows of the CSV: each zone, then every device, fan and unit counted in it. */
export function makeupCsv(res) {
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = [['Zone', 'Rooms', 'Row', 'Item', 'Exhaust (cfm)', 'Make-up (cfm)', 'Make-up wanted (cfm)', 'Net (cfm)', 'Make-up as % of exhaust', 'Result', 'Heat (MBH)']];
  for (const z of res.zones) {
    rows.push([z.name, z.rooms.join(' '), 'zone', '', Math.round(z.exhaust.cfm), Math.round(z.makeup.cfm), Math.round(z.target), Math.round(z.net), z.pct, STATUS[z.status], z.btuh == null ? '' : (z.btuh / 1000).toFixed(1)]);
    for (const x of z.exhaust.items) rows.push([z.name, z.rooms.join(' '), 'exhaust', x.label, Math.round(x.cfm), '', '', '', '', '', '']);
    for (const x of z.makeup.items) rows.push([z.name, z.rooms.join(' '), 'make-up', x.label, '', Math.round(x.cfm), '', '', '', '', '']);
  }
  return rows.map((r) => r.map(q).join(',')).join('\r\n');
}

/** The ZONE window: its name, its rooms and the make-up as a percent of the exhaust. -> the dialog. */
function zoneDialog(ws, z, after) {
  const known = ws.job.rooms.map((r) => r.number);
  const fName = h('input', { class: 'inp', value: z?.name || '', spellcheck: 'false', 'aria-label': 'Name' });
  const fRooms = h('input', { class: 'inp', value: z ? z.rooms.join(', ') : '', spellcheck: 'false', placeholder: 'for example 101, 102', 'aria-label': 'Rooms' });
  const fPct = h('input', { class: 'inp', value: z && Number.isFinite(z.makeupPct) ? String(z.makeupPct) : '', placeholder: '100 (balanced)', spellcheck: 'false', 'aria-label': 'Make-up (%)' });
  const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
  return modal({
    title: z ? 'EDIT ZONE' : 'ADD ZONE', width: 460,
    body: h('div', { class: 'tk-dlg' },
      row('Name', fName, 'What the zone is called: Kitchen, Dish room'),
      row('Rooms', fRooms, 'The room numbers in the zone, separated by commas (the rooms the takeoff has)'),
      row('Make-up (%)', fPct, 'How much make-up air the zone should have as a percent of its exhaust. Blank is 100: balanced'),
      h('div', { class: 'sl-hint' }, known.length ? `The takeoff's rooms: ${known.slice(0, 24).join(', ')}${known.length > 24 ? ` and ${known.length - 24} more` : ''}.` : 'The takeoff has no rooms: a zone needs room numbers it knows.')),
    buttons: [
      { label: 'OK', primary: true, action: () => {
        const pct = numOf(fPct.value);
        if (Number.isNaN(pct)) { fPct.classList.add('bad'); toast('Make-up (%): a number, or blank for 100', 'error'); return false; }
        fPct.classList.remove('bad');
        const r = ws.mod.apply(z ? `Zone ${z.name}` : `Add zone ${fName.value.trim()}`, (j) => setZone(j, { id: z?.id ?? null, name: fName.value, rooms: fRooms.value, makeupPct: pct }));
        if (!r) return ws.mod.lastNoop ? true : false;
        after?.();
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
}

/** CHECK > Make-Up Air. */
export function openMakeupAir(ws) {
  if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
  const std = () => ws.std || {};
  let res = makeupAir(ws.job, { standards: std() });
  const pick = h('select', { class: 'inp' });
  const a0 = ws.job.air || {};
  const fOut = h('input', { class: 'inp', value: numText(a0.winterOutdoorF), placeholder: 'none (no heat shown)', spellcheck: 'false', 'aria-label': 'Winter outdoor (°F)' });
  const fIn = h('input', { class: 'inp', value: numText(a0.indoorF), placeholder: 'none (no heat shown)', spellcheck: 'false', 'aria-label': 'Indoor (°F)' });
  const summary = h('div', { class: 'sl-hint' });
  const heatHint = h('div', { class: 'sl-hint' });
  const wrap = h('div', { class: 'ptable-wrap', style: { width: 'auto' } });
  const notes = h('div', { class: 'sl-hint' });
  const foot = h('div', { class: 'sl-hint' });
  const fill = (keep) => {
    pick.replaceChildren(...(res.zones.length ? res.zones.map((z, i) => h('option', { value: String(i) }, `${z.name} · ${z.rooms.join(', ')}`)) : [h('option', { value: '' }, 'No zone yet: Add Zone…')]));
    pick.value = keep < res.zones.length ? String(keep) : '0';
  };
  const show = () => {
    const z = res.zones[+pick.value];
    const dT = res.heat.dT;
    heatHint.textContent = res.heat.ok ? `Heating the make-up air ${dT} degrees: ${MAKEUP_SOURCES.heat.split(':')[0]} (verify).` : dT != null ? 'The indoor temperature is not over the winter outdoor one: no heat to show.' : 'Type the winter outdoor and the indoor design temperatures (your jurisdiction\'s) to see what the make-up air costs to heat.';
    const head = h('tr', null, ...['Zone', 'Exhaust', 'Make-up', 'Wanted', 'Net', 'Heat (MBH)', 'Result'].map((t) => h('th', null, t)));
    const tr = (x, i) => h('tr', { class: i === +pick.value ? 'pk sel' : 'pk', onclick: () => { pick.value = String(i); show(); } }, h('td', { title: x.rooms.join(', ') }, x.name), h('td', null, cfmNum(x.exhaust.cfm)), h('td', null, cfmNum(x.makeup.cfm)), h('td', { title: x.pct === 100 ? 'Balanced: the make-up equals the exhaust' : `${x.pct}% of the exhaust` }, cfmNum(x.target)), h('td', null, `${x.net > 0 ? '+' : ''}${cfmNum(x.net)}`), h('td', null, mbh(x.btuh)), h('td', null, x.status === 'short' || x.status === 'over' ? `${STATUS[x.status]} ${cfmText(Math.abs(x.diff))}` : STATUS[x.status]));
    const items = z ? [
      h('tr', null, ...['Counted in the zone', 'Kind', 'Exhaust', 'Make-up', '', '', 'Where it is'].map((t) => h('th', null, t))),
      ...z.exhaust.items.map((x) => h('tr', null, h('td', null, x.label), h('td', null, x.kind === 'fan' ? 'Exhaust fan' : 'Exhaust device'), h('td', null, cfmNum(x.cfm)), h('td'), h('td'), h('td'), h('td', null, x.kind === 'fan' ? 'Names the zone in Serves' : 'In one of its rooms'))),
      ...z.makeup.items.map((x) => h('tr', null, h('td', null, x.label), h('td', null, x.kind === 'unit' ? 'Make-up unit' : 'Make-up device'), h('td'), h('td', null, cfmNum(x.cfm)), h('td'), h('td'), h('td', null, x.kind === 'unit' ? 'Names the zone in Serves' : `Fed from ${x.unit}`))),
    ] : [];
    wrap.replaceChildren(h('table', { class: 'ptable' }, head, ...res.zones.map(tr), ...items));
    summary.textContent = z
      ? `${z.name}: exhaust ${cfmText(z.exhaust.cfm)}, make-up ${cfmText(z.makeup.cfm)}${z.pct === 100 ? '' : ` against ${z.pct}% of the exhaust, ${cfmText(z.target)}`}. ${z.status === 'ok' ? `Within ${cfmText(z.tol)} of what it should be.` : z.status === 'none' ? 'Nothing in its rooms is on a make-up unit, and no make-up unit names it in Serves.' : z.status === 'empty' ? 'No air device in its rooms is on exhaust or on a make-up unit.' : `${cfmText(Math.abs(z.diff))} ${z.status}; the band is ${cfmText(z.tol)} either way (Preferences > Takeoff Standards > Make-up air).`}`
      : 'A zone is a group of rooms you name, for example a kitchen. Add Zone… makes one; nothing is guessed into zones.';
    notes.textContent = res.notes.join('. ');
    notes.style.display = res.notes.length ? '' : 'none';
  };
  const redo = (label, fn) => {
    const keep = +pick.value || 0;
    if (!ws.mod.apply(label, fn)) return false;
    res = makeupAir(ws.job, { standards: std() }); fill(keep); show();
    return true;
  };
  const airChange = (field, key, what) => () => {
    const v = numOf(field.value);
    const was = ws.job.air?.[key];
    if (v === (Number.isFinite(was) ? was : null)) return;
    if (Number.isNaN(v)) { field.classList.add('bad'); toast(`${what}: a number, or blank for none`, 'error'); return; }
    field.classList.remove('bad');
    if (!redo(v == null ? `${what} cleared` : `${what} ${v}`, (j) => setAir(j, { [key]: v }))) field.classList.add('bad');
  };
  fOut.addEventListener('change', airChange(fOut, 'winterOutdoorF', 'Winter outdoor temperature'));
  fIn.addEventListener('change', airChange(fIn, 'indoorF', 'Indoor temperature'));
  pick.addEventListener('change', show);
  fill(0); show();
  foot.textContent = 'In cubic feet of air a minute, taken as drawn. The heat is 60 x the air\'s density x 0.24 x the make-up cfm x the temperature rise: 1.08 x cfm x the rise in standard air. Both the 0.24 and the standard density are from the handbook and not checked here: verify. Not in: the cooling load, humidity, or the building\'s pressure.';
  const reload = () => { res = makeupAir(ws.job, { standards: std() }); fill(Math.max(0, res.zones.length - 1)); show(); };
  return modal({
    title: 'MAKE-UP AIR', width: 880,
    body: h('div', { class: 'tk-dlg' },
      h('div', { class: 'drow', title: 'A group of rooms you named: its exhaust against its make-up air' }, h('label', null, 'Zone'), pick),
      h('div', { class: 'drow', title: 'The winter outdoor design temperature of the job\'s jurisdiction, for the heat to warm the make-up air' }, h('label', null, 'Winter outdoor (°F)'), fOut),
      h('div', { class: 'drow', title: 'The indoor design temperature the make-up air is warmed to' }, h('label', null, 'Indoor (°F)'), fIn),
      heatHint, summary, wrap, notes, foot),
    buttons: [
      { label: 'Add Zone…', action: () => { zoneDialog(ws, null, reload); return false; } },
      { label: 'Edit Zone…', action: () => { const z = ws.job.zones?.[+pick.value]; if (!z) { toast('No zone to edit: Add Zone… makes one', 'info'); return false; } zoneDialog(ws, z, () => { res = makeupAir(ws.job, { standards: std() }); fill(+pick.value || 0); show(); }); return false; } },
      { label: 'Delete Zone', action: () => { const z = ws.job.zones?.[+pick.value]; if (!z) { toast('No zone to delete', 'info'); return false; } redo(`Delete zone ${z.name}`, (j) => deleteZone(j, z.id)); return false; } },
      { label: 'Save CSV…', action: async () => {
        try {
          const path = await host.exportFile({ defaultName: `${ws.fileStem()} make-up air.csv`, data: `﻿${makeupCsv(res)}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
          if (path) toast(`Make-up air saved: ${path}`, 'ok');
        } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
        return false;
      } },
      { label: 'Close', primary: true },
    ],
  });
}
