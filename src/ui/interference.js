// (0.113.0 c114j) INSPECT > Interference: pick components or bodies (a component's bodies are checked against each other
// too), Include Coincident Faces, Compute. The INTERFERENCE window (written like CRASH CHECK) lists each pair that
// overlaps with the volume of solid in solid, and with the option the pairs that only touch face to face; the overlaps
// show in the canvas as red solids while the window is open. Click a row to pick the two parts and light its overlap;
// double-click to zoom to it. Export CSV… saves the list; Re-check works it out again with the parts as they are now.
// The kernel's handler is interference114 (src/kernel/features/asm114.js), the same exact common Fab Check's
// interference uses.
import * as THREE from 'three';
import { h, modal, toast, iconEl, moveModal } from './dom.js';
import { CommandDialog } from './dialog.js';
import { host } from '../io/host.js';
import { bodyName } from '../fab/names.js'; // (c119w: not the fab check)
import { pick } from '../view/picking.js';

const PICKS = new Set(['body', 'face']);

const vol = (v) => `${v < 0.01 ? v.toFixed(3) : v.toFixed(2)} in³`;
const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** The list as a spreadsheet: one row per pair. */
export function interferenceCSV(res, nameOf, compOf = () => '') {
  // (0.118.0) with the component each part is in (two parts of one name in two components told apart)
  const rows = [['Kind', 'Part', 'Other part', 'Overlap (in3)', 'At X', 'At Y', 'At Z', 'Part component', 'Other part component']];
  for (const p of res.pairs) rows.push([p.touch ? 'Touches' : 'Interference', nameOf(p.a), nameOf(p.b), p.touch ? '0' : p.volume.toFixed(4), ...(p.at || ['', '', '']).map((v) => (v === '' ? '' : (+v).toFixed(4))), compOf(p.a), compOf(p.b)]);
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** The groups the kernel checks: each picked component's bodies (one group), each picked body (its own). */
export function interferenceGroups(app, items) {
  const groups = [];
  for (const it of items) {
    if (it.kind === 'comp') { const ids = app.compBodies(it.comp).filter((id) => app.vp.bodies.has(id) && app.bodyShown(id)); if (ids.length) groups.push(ids); } else if (it.bodyId && app.vp.bodies.has(it.bodyId)) groups.push([it.bodyId]);
  }
  return groups;
}

/** Work it out: { pairs, checked, groups }. */
export async function computeInterference(app, items, { coincident = false } = {}) {
  const groups = interferenceGroups(app, items);
  const r = await app.kernel.call('interference114', { index: app.doc.marker - 1, groups, coincident });
  return { ...r, groups, coincident };
}

// ------------------------------------------------------------------ the command
export class InterferenceCmd {
  constructor(app) { this.app = app; this.id = 'interference'; this.def = { id: 'interference', label: 'Interference', icon: 'interference' }; this.hint = ''; }

  start() {
    const app = this.app;
    this.dlg = new CommandDialog(app, { title: 'INTERFERENCE', icon: 'interference', okLabel: 'Compute', onOK: () => this.compute(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    this.parts = d.selection('parts', 'Objects', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select the components or bodies to check', describe: (items) => `${items.length} ${items.length === 1 ? 'object' : 'objects'}` });
    this.coin = d.check('coincident', 'Include Coincident Faces', !!app.prefs.interferenceCoincident);
    d.info('Each pair that overlaps is listed with its volume; a component\'s own bodies are checked against each other too. With Include Coincident Faces, parts that only touch face to face are listed as well.');
    const pre = app.selection.filter((s) => s.kind === 'comp' || s.kind === 'body');
    if (pre.length) this.parts.set(pre.map((s) => this.item(s)).filter(Boolean));
    d.onChange((id) => { if (id === 'parts') this.show(); });
    app.setCommand(this);
    this.show();
    d.refresh();
  }

  /** A pick: a part in a component picks its whole component, else the body. */
  item(it) {
    const app = this.app;
    if (it.kind === 'comp') return { kind: 'comp', comp: it.comp, key: `comp:${it.comp}` };
    const c = it.bodyId ? app.topCompOf(it.bodyId) : null;
    return c ? { kind: 'comp', comp: c, key: `comp:${c}` } : it.bodyId ? { kind: 'body', bodyId: it.bodyId, key: `body:${it.bodyId}` } : null;
  }
  acceptPick(sel, it) { const x = this.item(it); if (!x) return false; for (const k of Object.keys(it)) delete it[k]; Object.assign(it, x); return true; }
  takesComps() { return true; }
  takesBodies() { return true; }
  show() { this.app.setSelection(this.parts.items.map((i) => (i.kind === 'comp' ? { kind: 'comp', comp: i.comp, key: i.key } : i))); }

  // canvas: picks go to the box (FeatureCommand's way)
  pointerMove(info) {
    const it = pick(this.app.vp, info.x, info.y, PICKS);
    this.app.vp.setHover(it?.bodyId ? { kind: 'body', bodyId: it.bodyId } : null);
    return true;
  }
  click(info) {
    const it = pick(this.app.vp, info.x, info.y, PICKS);
    if (!it) return true;
    if (this.acceptPick(this.parts, it)) this.dlg.pickItem(it);
    return true;
  }
  browserPick(item) { if (this.acceptPick(this.parts, item)) this.dlg.pickItem(item); return true; }

  async compute() {
    const app = this.app;
    const items = this.parts.items.slice();
    const coincident = !!this.coin.value;
    if (!items.length) { this.dlg.message('Select the components or bodies to check'); return false; }
    if (interferenceGroups(app, items).flat().length < 2 && !items.some((i) => i.kind === 'comp' && app.compBodies(i.comp).length >= 2)) { this.dlg.message('Pick at least two bodies, or a component with two or more'); return false; }
    if (app.prefs.interferenceCoincident !== coincident) { app.prefs.interferenceCoincident = coincident; app.savePrefs?.(); }
    this.cleanup();
    return openInterference(app, items, { coincident });
  }
  enter() { return this.dlg?.ok(); }
  key() { return false; }
  cleanup() { if (this.app.command === this) this.app.endCommand(); this.app.vp.setHover(null); const d = this.dlg; this.dlg = null; d?.close(); }
  cancel() { this.cleanup(); this.app.setSelection([]); }
}

// ------------------------------------------------------------------ the window
let current = null;

/** Open the INTERFERENCE window for these picks and work it out. -> its handle. */
export async function openInterference(app, items, { coincident = false } = {}) {
  if (current) current.close();
  const st = { res: null, busy: false, sel: null, coincident };
  // a body's name; two bodies of one name in the list (in two components) each with its component: "Body1 (Skid:1)"
  const compOf = (id) => { const p = app.compPath?.(app.compOfBody?.(id)) || []; return p.length ? p.map((c) => app.compLabel(c)).join(' > ') : 'top level'; };
  const nameOf = (id) => {
    const n = bodyName(app, id);
    const ids = new Set((st.res?.pairs || []).flatMap((p) => [p.a, p.b]));
    return [...ids].some((x) => x !== id && bodyName(app, x) === n) ? `${n} (${compOf(id)})` : n;
  };
  const summary = h('div', { class: 'cl-sum' });
  const table = h('table', { class: 'cl-table' });
  const why = h('div', { class: 'fab-why' });
  const group = new THREE.Group();
  group.name = 'interference';
  app.vp.groups.overlay.add(group);
  const mats = {
    on: new THREE.MeshBasicMaterial({ color: 0xd9483b, transparent: true, opacity: 0.85, depthTest: false }),
    off: new THREE.MeshBasicMaterial({ color: 0xd9483b, transparent: true, opacity: 0.45, depthTest: false }),
  };
  const keyOf = (p) => `${p.a}|${p.b}`;

  function draw() {
    for (const m of [...group.children]) { group.remove(m); m.geometry.dispose(); }
    for (const p of st.res?.pairs || []) {
      if (!p.mesh?.positions?.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.mesh.positions), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(p.mesh.indices), 1));
      const mesh = new THREE.Mesh(g, st.sel === keyOf(p) ? mats.on : mats.off);
      mesh.renderOrder = 998;
      mesh.userData.key = keyOf(p);
      group.add(mesh);
    }
    app.vp.requestRender();
  }

  function select(p, tr) {
    st.sel = p ? keyOf(p) : null;
    for (const x of table.querySelectorAll('tr.sel')) x.classList.remove('sel');
    if (p) tr?.classList.add('sel');
    app.setSelection(p ? [p.a, p.b].filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })) : []);
    for (const m of group.children) m.material = m.userData.key === st.sel ? mats.on : mats.off;
    renderWhy();
    app.vp.requestRender();
  }

  function zoomTo(p) {
    const box = new THREE.Box3();
    for (const id of [p.a, p.b]) {
      const g = app.vp.bodies.get(id)?.mesh?.geometry;
      if (!g) continue;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(g.boundingBox);
    }
    if (p.at) app.vp.nav.fitSphere(new THREE.Vector3(...p.at), Math.max(1, box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() * 0.25));
    else if (!box.isEmpty()) app.vp.fitBox(box);
  }

  function renderWhy() {
    why.innerHTML = '';
    const p = st.res?.pairs.find((x) => keyOf(x) === st.sel);
    if (p) {
      why.append(h('b', null, p.touch ? `${nameOf(p.a)} touches ${nameOf(p.b)}. ` : `${nameOf(p.a)} and ${nameOf(p.b)} overlap. `),
        p.touch ? 'Their faces lie on each other: no solid in solid.' : `${vol(p.volume)} of solid in solid, shown in red in the canvas.`);
      return;
    }
    if (st.busy || !st.res) { why.append('Working out where the parts picked run into each other…'); return; }
    why.append(`Checked ${st.res.checked} ${st.res.checked === 1 ? 'pair' : 'pairs'} whose boxes meet among the parts picked (a component's own bodies against each other too). An overlap is solid in solid; the overlaps show in red while this window is open.`);
    if (st.coincident) why.append(' Parts that only touch face to face are listed as Touches.');
    if (st.res.pairs.length) why.append(' Click a row to pick its two parts; double-click to zoom to it.');
  }

  function render() {
    summary.innerHTML = '';
    table.classList.toggle('fab-busy', st.busy);
    if (st.busy) summary.append(h('span', null, h('span', { class: 'jd-dot busy' }), 'Checking…'));
    else if (st.res) {
      const over = st.res.pairs.filter((p) => !p.touch), touch = st.res.pairs.filter((p) => p.touch);
      summary.append(h('span', null, h('b', null, String(over.length)), ` ${over.length === 1 ? 'interference' : 'interferences'}`),
        ...(st.coincident ? [h('span', null, h('b', null, String(touch.length)), ` touching`)] : []),
        h('span', null, h('b', null, String(st.res.checked)), ` ${st.res.checked === 1 ? 'pair' : 'pairs'} checked`));
    }
    table.innerHTML = '';
    table.append(h('thead', null, h('tr', null, h('th', null, 'Parts'), h('th', null, 'Overlap'))));
    const tb = h('tbody');
    const list = st.res?.pairs || [];
    if (st.res && !list.length) tb.append(h('tr', { class: 'fab-none' }, h('td', { colspan: '2' }, st.coincident ? 'No interference: nothing overlaps or touches.' : 'No interference: nothing overlaps.')));
    for (const p of list) {
      const tr = h('tr', { class: st.sel === keyOf(p) ? 'sel' : '', title: `${nameOf(p.a)} and ${nameOf(p.b)}` },
        h('td', null, Object.assign(iconEl(p.touch ? 'warn' : 'error', `cl-ic fab-sev ${p.touch ? 'warn' : 'error'}`), { title: p.touch ? 'Touches' : 'Interference' }), `${nameOf(p.a)} ↔ ${nameOf(p.b)}`),
        h('td', null, p.touch ? 'touches' : vol(p.volume)));
      tr.onclick = () => select(st.sel === keyOf(p) ? null : p, tr);
      tr.ondblclick = () => { if (st.sel !== keyOf(p)) select(p, tr); zoomTo(p); };
      tb.append(tr);
    }
    table.append(tb);
    renderWhy();
  }

  async function run() {
    if (st.busy) return;
    st.busy = true; st.sel = null;
    render();
    try { st.res = await computeInterference(app, items, { coincident: st.coincident }); } catch (e) { toast(`Interference failed: ${e.message || e}`, 'error'); }
    st.busy = false;
    if (current === handle) { render(); draw(); }
  }

  async function exportCSV() {
    if (!st.res || st.busy) { toast('Wait for the check to finish', 'info'); return; }
    try {
      const path = await host.exportFile({ defaultName: `${app.doc.name} interference.csv`, data: `\uFEFF${interferenceCSV(st.res, nameOf, compOf)}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Interference saved: ${path}`, 'ok', 3000);
    } catch (e) { toast(`Could not save: ${e.message || e}`, 'error'); }
  }

  render();
  const body = h('div', { class: 'cutlist crash' }, summary, h('div', { class: 'cl-scroll' }, table), h('div', { class: 'cl-head' }, 'WHY'), why);
  // it points into the model: unless it was moved before, it opens low (just above the navigation bar), left of the
  // messages column, as CRASH CHECK and FAB CHECK do
  const place = (el) => {
    const r0 = el.getBoundingClientRect();
    const navTop = app.ui?.navbar?.getBoundingClientRect().top || window.innerHeight;
    const toastLeft = window.innerWidth - 16 - Math.max(document.getElementById('toasts')?.offsetWidth || 0, 420) - 8;
    moveModal(el, r0.right > toastLeft ? Math.max(8 - r0.left, toastLeft - r0.right) : 0, Math.max(0, navTop - 12 - r0.bottom));
  };
  const m = modal({
    title: 'INTERFERENCE', body, width: 760, cls: 'crash-modal', place,
    buttons: [
      { label: 'Export CSV…', action: () => { exportCSV(); return false; } },
      { label: 'Re-check', action: () => { run(); return false; } },
      { label: 'Close', primary: true },
    ],
    onClose: () => {
      off();
      for (const x of [...group.children]) x.geometry.dispose();
      app.vp.groups.overlay.remove(group);
      mats.on.dispose(); mats.off.dispose();
      app.vp.requestRender();
      if (current === handle) current = null;
      app.setSelection([]);
    },
  });
  m.el.parentElement.classList.add('nonmodal');
  const offs = [app.on('docLoaded', () => m.close())];
  const off = () => offs.forEach((f) => f());
  const handle = { close: m.close, el: m.el, result: () => st.res, busy: () => st.busy, run, select: (i) => select(st.res?.pairs[i] || null, table.querySelectorAll('tbody tr')[i]), group };
  current = handle;
  await run();
  return handle;
}

export const interferenceWindow = () => current;
