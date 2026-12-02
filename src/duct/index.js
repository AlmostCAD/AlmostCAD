// DUCT toolset registration: one command per catalog fitting, the DUCT tab, resolvers, open-end markers (Side A orange,
// Side B blue like JDuctCAM), the selected fitting's info card, body names / icons, the duct job row in the browser,
// the JDuctCAM hand-off commands and the marking menu ring.
import { isWeb } from '../core/web.js';
import * as THREE from 'three';
import { addDesignTab } from '../commands/index.js';
import { DuctCmd, ductEnds } from '../commands/duct.js';
import { registerDuctResolvers, ductValues, ductOptions } from './resolve.js';
import { FITTINGS, DUCT_STANDARDS, END_NAMES, connLabel, seamLabel, materialLabel, slipDriveText, fittingLabel, densityOf, gaugeT } from './catalog.js';
import { openDuctList } from '../ui/ductList.js';
import { FAB_LABEL, fabNumbersFor, fabSearch } from './fabNumbers.js';
import { openDuctFlats } from '../ui/ductFlats.js';
import { jdStatus, jdLaunch } from './jductcam.js';
import { JDFIT_COMMAND, registerJdfitResolvers } from './jdfit.js';
import { fittingSpec } from './jdfittings.js';
import { h, iconEl, toast, showMenu } from '../ui/dom.js';
import { frameWindow } from '../ui/winframe.js';

const designOnly = (app) => app.workspace === 'design';
const isDuctBody = (app, id) => (app.bodyList || []).some((b) => b.id === id && b.kind === 'duct');

function fittingCommand(key) {
  const def = FITTINGS[key];
  const fab = fabNumbersFor(key).map((r) => r.num);
  const fabTip = fab.length ? ` ${FAB_LABEL} ${fab.length > 6 ? `${fab.slice(0, 6).join(', ')}…` : fab.join(', ')}.` : '';
  return {
    id: `duct.${key}`, label: def.label, icon: def.icon, context: 'model', enabled: designOnly, edits: 'duct', editsWhen: (f) => f.fit === key,
    tip: `${def.label}: AlmostCAM ${def.api.replace(/_/g, ' ')}. Connect it to an open duct end, or start it at a point.${fabTip}`, fab,
    run: async (app, args) => {
      if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      const cmd = new DuctCmd(app, { id: `duct.${key}`, label: def.label, icon: def.icon, featureType: 'duct', baseName: def.short.replace(/\s+/g, ''), fit: key, fabNum: args?.fabNum }, args?.edit || null);
      await cmd.start();
    },
  };
}

/** The selected duct body (a picked body or face of one). */
const selectedDuct = (app) => app.selection.find((s) => s.bodyId && isDuctBody(app, s.bodyId))?.bodyId || null;

export const DUCT_COMMANDS = [
  ...Object.keys(FITTINGS).map(fittingCommand),
  JDFIT_COMMAND,
  { id: 'duct.list', label: 'Duct Fittings', icon: 'duct-run', context: 'any', noRepeat: true, tip: 'Every duct fitting as an AlmostCAM takeoff: sizes, connectors, seams, weights, nest preview and Generate.', run: (app) => openDuctList(app) },
  {
    id: 'duct.flats', label: 'Flat Patterns (AlmostCAM)', icon: 'duct-flat-patterns', context: 'any', noRepeat: true,
    tip: 'The shop blanks of the selected duct fitting, straight from AlmostCAM (every notch and allowance is your shop standard).',
    run: (app) => {
      const id = selectedDuct(app) || app.lastDuctEnd?.bodyId || (app.bodyList || []).find((b) => b.kind === 'duct')?.id;
      if (!id) { toast('Select a duct fitting', 'info'); return; }
      openDuctFlats(app, id);
    },
  },
  { id: 'duct.send', label: 'Send to AlmostCAM', icon: 'send-jductcam', context: 'any', noRepeat: true, tip: 'Open the duct job: nest preview, Generate in AlmostCAM, or save the job file.', run: (app) => openDuctList(app) },
  {
    id: 'duct.startJd', label: 'Start AlmostCAM', icon: 'send-jductcam', context: 'any', noRepeat: true, tip: 'Start AlmostCAM on this PC (no browser window) for flat patterns and cutting.',
    run: async (app) => {
      const st = await jdStatus(app);
      if (st.running) { toast(`AlmostCAM ${st.version} is already running`, 'ok'); return; }
      try { const s = await jdLaunch(app); toast(`AlmostCAM ${s.version} is running`, 'ok'); } catch (e) { toast(e.message, 'error', 7000); }
    },
  },
];

export const DUCT_TAB = {
  id: 'duct', label: 'DUCT', groups: [
    {
      label: 'RECT', buttons: ['duct.straight', 'duct.radiusElbow', 'duct.sqElbow', 'duct.transition', 'duct.sqToRound', 'duct.tee'],
      menu: ['duct.straight', '-', 'duct.radiusElbow', 'duct.sqThroatElbow', 'duct.sqElbow', '-', 'duct.transition', 'duct.boot', 'duct.sqToRound', '-', 'duct.tee', 'duct.cross', 'duct.tap', 'duct.endCap'],
    },
    {
      label: 'ROUND', buttons: ['duct.roundStraight', 'duct.goreElbow', 'duct.reducer', 'duct.roundTee'],
      menu: ['duct.roundStraight', 'duct.goreElbow', 'duct.reducer', '-', 'duct.roundTee', 'duct.lateral', 'duct.roundCross', 'duct.roundCap'],
    },
    { label: 'MODIFY', buttons: ['move'], menu: ['move', 'combine', '-', 'parameters', 'delete'] },
    { label: 'CONSTRUCT', buttons: ['plane.offset'], menu: ['plane.offset', 'plane.angle', 'plane.mid', 'plane.3pt', '-', 'axis.edge', 'axis.cyl', 'axis.2pt'] },
    { label: 'INSPECT', buttons: ['measure', 'duct.list'], menu: ['measure', 'section', '-', 'duct.list'] },
    { label: 'ALMOSTCAM', buttons: ['duct.jductcam', 'duct.flats', 'duct.send'], menu: ['duct.jductcam', '-', 'duct.flats', 'duct.send', '-', 'duct.startJd'] },
  ],
};

export function registerDuctTools(app) {
  app.register(DUCT_COMMANDS);
  (app.searchExtras ||= []).push(fabSearch);
  addDesignTab(DUCT_TAB, 'steel');
  registerDuctResolvers();
  registerJdfitResolvers();

  // body names "Straight 1", "Elbow 2" (stable while sizes change) and icons per fitting
  app.bodyNamers = app.bodyNamers || [];
  app.bodyNamers.push((b, doc) => {
    if (b.kind !== 'duct') return null;
    // a JDuctCAM fitting by its JDuctCAM name ("Y branch 1")
    const short = FITTINGS[b.meta?.duct?.fit]?.short || (b.meta?.duct?.fit === 'jductcam' ? fittingSpec(b.meta.duct.jtype)?.label || 'AlmostCAM Fitting' : 'Duct');
    const c = doc.data.counters;
    const key = `duct:${short}`;
    c[key] = (c[key] || 0) + 1;
    return `${short} ${c[key]}`;
  });
  app.bodyIconFor = ((prev) => (b) => (b.kind === 'duct' ? FITTINGS[b.meta?.duct?.fit]?.icon || (b.meta?.duct?.fit === 'jductcam' ? 'app-jductcam' : 'duct-straight') : prev ? prev(b) : null))(app.bodyIconFor);
  app.timelineIconFor = ((prev) => (f) => (f.type === 'duct' ? FITTINGS[f.fit]?.icon || null : f.type === 'jdfit' ? 'app-jductcam' : prev ? prev(f) : null))(app.timelineIconFor);

  // open-end markers + info card
  const redraw = () => { drawEndMarkers(app); showDuctCard(app); };
  for (const ev of ['display', 'mode', 'tab', 'workspace', 'command', 'selection', 'selectionInputChanged']) app.on(ev, redraw);
  app.on('docLoaded', () => { app.lastDuctEnd = null; });

  // browser: the duct job row
  app.browserSections = app.browserSections || [];
  app.browserSections.push((panel) => {
    const n = (app.bodyList || []).filter((b) => b.kind === 'duct').length;
    if (!n) return;
    const job = app.doc.data.ductJob?.number || '';
    panel.row({
      depth: 1, label: `Duct Job${job ? ` ${job}` : ''} (${n} fitting${n === 1 ? '' : 's'})`, icon: 'duct-run',
      onDbl: () => openDuctList(app),
      onMenu: (e) => showMenu([
        { label: 'Duct Fittings…', icon: 'duct-run', action: () => openDuctList(app) },
        ...(isWeb() ? [] : [{ label: 'Start AlmostCAM', icon: 'send-jductcam', action: () => app.runCommand('duct.startJd') }]),
      ], { x: e.clientX, y: e.clientY }),
    });
  });
  // body context menu
  app.bodyMenuExtras.push((bodyId, info) => (info?.kind === 'duct' ? [
    { sep: true },
    ...(isWeb() ? [] : [{ label: 'Flat Patterns (AlmostCAM)…', icon: 'duct-flat-patterns', action: () => openDuctFlats(app, bodyId) }]),
    { label: 'Duct Fittings…', icon: 'duct-run', action: () => openDuctList(app) },
  ] : []));
  // marking menu on the DUCT tab
  app.markingRings = app.markingRings || {};
  app.markingRings['tab:duct'] = {
    ring: ['repeat', 'delete', 'duct.radiusElbow', 'undo', 'redo', 'duct.transition', 'duct.straight', isWeb() ? 'duct.list' : 'duct.flats'],
    list: ['duct.straight', 'duct.radiusElbow', 'duct.sqElbow', 'duct.transition', 'duct.sqToRound', 'duct.tee', '-', 'duct.roundStraight', 'duct.goreElbow', 'duct.reducer', 'duct.roundTee', '-', 'duct.list'],
  };
}

// ------------------------------------------------------------------ open-end markers
const COLORS = { a: DUCT_STANDARDS.display.sideA, b: DUCT_STANDARDS.display.sideB };
const endColor = (id) => new THREE.Color(COLORS[id] || DUCT_STANDARDS.display.branch).getHex();

/** Outline of an opening (outside of the wall) as a closed polyline. */
function endOutline(e, T) {
  const n = e.n, x = e.x;
  const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
  const P = (u, v) => [e.o[0] + x[0] * u + y[0] * v, e.o[1] + x[1] * u + y[1] * v, e.o[2] + x[2] * u + y[2] * v];
  const pts = [];
  if (e.shape === 'round') {
    const r = e.dia / 2 + T;
    for (let i = 0; i <= 64; i++) { const a = (2 * Math.PI * i) / 64; pts.push(P(r * Math.cos(a), r * Math.sin(a))); }
  } else {
    const hw = e.w / 2 + T, hd = e.d / 2 + T;
    for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [-hw, -hd]]) pts.push(P(u, v));
  }
  const seg = [];
  for (let i = 0; i + 1 < pts.length; i++) seg.push(...pts[i], ...pts[i + 1]);
  return seg;
}

function drawEndMarkers(app) {
  const vp = app.vp;
  const g = vp.groups.overlay;
  for (const c of [...g.children]) if (c.userData.ductEnds) { g.remove(c); vp.disposeObject(c); }
  for (const l of app._ductLabels || []) l.remove();
  app._ductLabels = [];
  const cmd = app.command instanceof DuctCmd ? app.command : null;
  // DESIGN's: another workspace (RENDER's picture, SHOP's floor) shows none (setWorkspace says 'workspace', not 'tab')
  const show = (app.workspace || 'design') === 'design' && app.mode === 'model' && (app.tab === 'duct' || !!cmd);
  if (!show) { vp.requestRender(); return; }
  const picked = cmd?.conn?.items?.[0]?.kind === 'ductEnd' ? cmd.conn.items[0].key : null;
  for (const e of ductEnds(app)) {
    const vb = vp.bodies.get(e.bodyId);
    if (!vb || !vb.visible || cmd?.editing?.id === e.bodyId) continue;
    const key = `${e.bodyId}:${e.id}`;
    if (!e.open && key !== picked) continue;
    const T = (app.bodyList.find((b) => b.id === e.bodyId)?.meta?.duct?.T) || 0.03;
    const l = vp.fatLines(endOutline(e, T), endColor(e.id), key === picked ? 4 : 2.2, { depthTest: false, renderOrder: 9, opacity: key === picked ? 1 : 0.9 });
    l.userData.ductEnds = true;
    l.userData.noPick = true;
    g.add(vp.follow(l, e.bodyId)); // pulled apart with its fitting in an exploded view
    const tag = h('div', { class: `duct-end-tag e-${e.id}${key === picked ? ' on' : ''}`, title: `${END_NAMES[e.id] || e.id} · ${connLabel(e.conn)}` }, e.id.toUpperCase());
    app._ductLabels.push(vp.addLabel(tag, e.o, { dx: -8, dy: -8, bodyId: e.bodyId }));
  }
  vp.requestRender();
}

// ------------------------------------------------------------------ info card of the selected fitting
let cardSeq = 0;
async function showDuctCard(app) {
  app._ductCard?.remove();
  app._ductCard = null;
  const id = (app.workspace || 'design') === 'design' && app.mode === 'model' && !app.command ? selectedDuct(app) : null;
  if (!id) return;
  const f = app.doc.feature(id);
  if (!f || f.type !== 'duct') return;
  const def = FITTINGS[f.fit];
  let v, o;
  try { v = ductValues(app.doc, f); o = ductOptions(f); } catch { return; }
  const my = ++cardSeq;
  const name = app.doc.bodyState(id).name || id;
  const rows = [];
  const kv = (k, val) => h('div', { class: 'dc-row' }, h('span', { class: 'dc-k' }, k), h('span', { class: 'dc-v' }, val));
  rows.push(h('div', { class: 'fc-size' }, fittingLabel(f.fit, v)));
  rows.push(h('div', { class: 'fc-sub' }, `${def.label} · AlmostCAM ${def.api}`));
  for (const e of def.ends) {
    const key = `end${e.toUpperCase()}`;
    const fl = (o[key] === 'flange_out' || o[key] === 'flange_in') ? ` ${app.fmtLen(e === 'a' ? o.flangeA : o.flangeB)}` : '';
    rows.push(kv(END_NAMES[e], `${connLabel(o[key])}${fl}`));
  }
  rows.push(kv('Seam', seamLabel(o.seam)));
  rows.push(kv('Metal', `${o.gauge} ga ${materialLabel(o.material)} (${gaugeT(o.material, o.gauge).toFixed(4)}")`));
  const sd = slipDriveText(f.fit, v, o);
  if (sd) rows.push(h('div', { class: 'dc-sd' }, sd.text));
  const wt = h('div', { class: 'fc-sub' }, '');
  rows.push(wt);
  const head = h('div', { class: 'fc-head' }, iconEl(def.icon), h('span', null, name.toUpperCase()), h('span', { class: 'spacer' }),
    isWeb() ? null : h('span', { class: 'dc-link', title: 'Flat patterns from AlmostCAM', onclick: () => openDuctFlats(app, id) }, iconEl('duct-flat-patterns')));
  const card = h('div', { class: 'flat-card duct-card' }, head, ...rows);
  app.ui.canvasWrap.append(card);
  frameWindow(card, head, { key: 'card', sizeKey: 'card:duct', minW: 220, minH: 80, wrap: true });
  app._ductCard = card;
  try {
    const mp = await app.kernel.call('massProps', { index: app.doc.marker - 1, bodyId: id });
    if (my !== cardSeq) return;
    const T = gaugeT(o.material, o.gauge);
    wt.textContent = `${(mp.volume * densityOf(o.material)).toFixed(1)} lb · ${(mp.volume / T / 144).toFixed(1)} sq ft of metal${(o.qty || 1) > 1 ? ` · qty ${o.qty}` : ''}`;
  } catch { /* not built */ }
}
