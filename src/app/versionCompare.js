// Compare two versions of a design (0.113.0 c114v, Version History > Compare): both worked out in a geometry engine of
// their own (the design shown keeps its own engine and stays as it is), drawn in the viewport over each other (Overlay)
// or side by side, with what was added, removed and changed listed in COMPARE VERSIONS:
//   - bodies are told apart by id and by their measures (volume, area, centre, box: the same within a millionth)
//   - timeline steps by id and by what they hold (a step whose sizes changed is changed)
//   - colours: added green, removed red, changed yellow (= the theme's --green / --red / --yellow), the same in the
//     body grey; in Overlay the earlier version's changed and removed bodies are drawn see-through
//   - a row picked lights its body and turns the view to it; a second click lets it go
//   - Compare ends with Done or the panel's X, and by itself when a command starts, another tab or workspace is shown:
//     the design comes back exactly as it was (its bodies, sketches, the camera)
import * as THREE from 'three';
import { h, toast } from '../ui/dom.js';
import { Doc } from '../doc/document.js';
import { Regenerator } from '../doc/regen.js';
import { KernelClient } from '../kernel/client.js';
import { shopPanel, section, hint, button, checkRows, runSection, fill } from '../shop/panel.js';
import { COLORS } from '../view/viewport.js';
import { diffFeatures, diffBodies, diffWords, entryOf } from '../doc/versions.js';

// the comparison's colours are the viewport's (COLORS: = the theme's --green / --red / --yellow)
export const ADDED = COLORS.versionAdded;
export const REMOVED = COLORS.versionRemoved;
export const CHANGED = COLORS.versionChanged;
/** The gap between the two versions side by side, as a share of the bigger one's width (at least 2"). */
const SIDE_GAP = 0.25;
/** The viewport groups put away while comparing. */
const PUT_AWAY = ['bodies', 'sketch', 'construct'];

/**
 * A design's text worked out in `kernel` (an engine of its own): -> { doc, bodies: [{ id, kind, color, name, mesh,
 * volume, area, center, bbox }], errors (steps that failed) }. The bodies hidden in that version are left out.
 */
export async function buildVersion(kernel, text, prefs = {}) {
  const doc = Doc.parse(text);
  const host = { doc, kernel, prefs, res: null, emit() {}, applyDisplay(res) { this.res = res; } };
  const regen = new Regenerator(host);
  regen.learn = false;
  await regen.run(0, { full: true });
  const index = doc.marker - 1;
  const bodies = [];
  for (const b of host.res?.bodies || []) {
    if (!b.mesh) continue;
    const st = doc.data.bodies?.[b.id] || {};
    if (st.visible === false) continue;
    let mp = null;
    try { mp = await kernel.call('massProps', { index, bodyId: b.id }); } catch { mp = null; }
    bodies.push({ id: b.id, kind: b.kind, color: b.color, name: st.name || b.nameHint || b.id, mesh: b.mesh, ...(mp || {}) });
  }
  const errors = [...regen.status.values()].filter((s) => s.status === 'error').length;
  return { doc, bodies, errors };
}

/** Two design texts worked out in a new engine (let go after): -> { A, B, bodies: diffBodies, features: diffFeatures }. */
export async function compareTexts(app, textA, textB) {
  const kernel = new KernelClient(app.kernel.url);
  try {
    await kernel.call('init', app.kernel.initArgs || {});
    const A = await buildVersion(kernel, textA, app.prefs);
    const B = await buildVersion(kernel, textB, app.prefs);
    return { A, B, bodies: diffBodies(A.bodies, B.bodies), features: diffFeatures(A.doc.data, B.doc.data, { valueA: (n) => A.doc.paramValue(n), valueB: (n) => B.doc.paramValue(n) }) };
  } finally {
    try { kernel.worker.terminate(); } catch { /* gone */ }
  }
}

/** Ends the comparison shown (if any): the design comes back as it was. */
export function closeCompare(app) {
  app.versionCompare?.close();
}

/**
 * Compare versions a and b (numbers) of the design file at `path`. -> the CompareView (app.versionCompare), or null when
 * it could not be made (said in a toast).
 */
export async function openCompare(app, { path, name, a, b, index }) {
  closeCompare(app);
  if (app.mode === 'sketch' && app.sketch) await app.sketch.finish();
  await app.cancelCommand();
  if (app.workspace !== 'design') await app.setWorkspace('design');
  const textOf = async (n) => (await app.versionText(path, n, index));
  const view = new CompareView(app, { path, name, a, b, index });
  view.panel.show();
  fill(view.panel.body, hint(`Working out v${a} and v${b}…`));
  let res;
  try {
    res = await compareTexts(app, await textOf(a), await textOf(b));
  } catch (e) {
    view.panel.hide();
    toast(`The versions could not be compared: ${e.message || e}`, 'error', 6000);
    return null;
  }
  view.start(res);
  return view;
}

class CompareView {
  constructor(app, { path, name, a, b, index }) {
    this.app = app;
    this.path = path;
    this.name = name;
    this.a = a;
    this.b = b;
    this.labelA = `v${a}`;
    this.labelB = `v${b}${index?.latest?.n === b ? ' (latest)' : ''}`;
    this.mode = 'overlay';
    this.picked = null;
    this.group = null;
    this.objs = [];
    this.panel = app._comparePanel ||= shopPanel(app, { id: 'vh-compare', title: 'COMPARE VERSIONS', key: 'vh-compare', minW: 300, minH: 220, onClose: () => app.versionCompare?.close({ panel: false }) });
    // (the latest's entry: the bodies' pictures are not needed; the entries say what each version is)
    this.entryA = entryOf(index, a);
    this.entryB = entryOf(index, b);
  }

  /** The comparison worked out: the design put away, the two versions drawn, the list shown. */
  start(res) {
    const app = this.app, vp = app.vp;
    this.res = res;
    const nav = vp.nav;
    this.saved = {
      cam: { yaw: nav.yaw, pitch: nav.pitch, roll: nav.roll, freeQuat: nav.freeQuat ? nav.freeQuat.clone() : null, target: nav.target.clone(), dist: nav.dist, orthoNow: nav.orthoNow },
      shown: PUT_AWAY.map((k) => [k, vp.groups[k].visible]),
    };
    for (const k of PUT_AWAY) vp.groups[k].visible = false;
    this.group = new THREE.Group();
    this.group.name = 'version-compare';
    vp.groups.overlay.add(this.group);
    app.versionCompare = this;
    // it ends by itself when the design is changed or another one shown
    const end = () => this.close();
    this.off = [
      ['command', (c) => { if (c) end(); }], ['docLoaded', end], ['workspace', end],
    ].map(([ev, fn]) => { app.on(ev, fn); return () => app.off?.(ev, fn); });
    this.draw(true);
    this.render();
    app.updateHint(`Comparing ${this.labelA} and ${this.labelB} of ${this.name}`);
  }

  /** The two versions drawn (Overlay or Side by Side); fit: the view framed on them. */
  draw(fit = false) {
    const vp = this.app.vp;
    for (const o of this.objs) vp.disposeObject(o.group);
    this.group.clear();
    this.objs = [];
    const { A, B, bodies: d } = this.res;
    const status = new Map();
    for (const k of ['added', 'removed', 'changed', 'same']) for (const r of d[k]) status.set(r.id, k);
    const boxOf = (list) => {
      const bx = new THREE.Box3();
      for (const b of list) if (b.mesh?.positions?.length) bx.union(new THREE.Box3().setFromArray(b.mesh.positions));
      return bx;
    };
    const side = this.mode === 'side';
    let dx = 0;
    if (side) {
      const ba = boxOf(A.bodies), bb = boxOf(B.bodies);
      if (!ba.isEmpty() && !bb.isEmpty()) {
        const w = Math.max(ba.max.x - ba.min.x, bb.max.x - bb.min.x);
        dx = bb.min.x - Math.max(2, w * SIDE_GAP) - ba.max.x;
      }
    }
    const add = (b, which, color, ghost) => {
      const o = vp.makeBody({ id: `${which}:${b.id}`, kind: b.kind, color, mesh: b.mesh, visible: true, name: b.name });
      if (ghost) o.mesh.material = vp.ghostMaterial(b.kind, color);
      o.mesh.userData.noPick = true;
      o.group.position.x = which === 'a' ? dx : 0;
      this.group.add(o.group);
      this.objs.push({ which, id: b.id, kind: b.kind, color, ghost, ...o });
    };
    const col = (st) => (st === 'added' ? ADDED : st === 'removed' ? REMOVED : st === 'changed' ? CHANGED : COLORS.body);
    if (side) {
      for (const b of A.bodies) add(b, 'a', col(status.get(b.id) === 'changed' ? 'changed' : status.get(b.id) === 'same' ? 'same' : 'removed'), false);
      for (const b of B.bodies) add(b, 'b', col(status.get(b.id)), false);
    } else {
      for (const b of B.bodies) add(b, 'b', col(status.get(b.id)), false);
      // the earlier version's shape of what changed or went, see-through over the later one
      for (const b of A.bodies) { const st = status.get(b.id); if (st === 'removed' || st === 'changed') add(b, 'a', REMOVED, true); }
    }
    this.light();
    vp.markSceneDirty();
    if (fit) this.fit();
    vp.requestRender();
  }

  /** The row picked lit in the accent (both versions of it), the rest in their colours. */
  light() {
    const vp = this.app.vp;
    for (const o of this.objs) {
      const on = this.picked && o.id === this.picked.id;
      const color = on ? COLORS.selFace : o.color;
      o.mesh.material = o.ghost && !on ? vp.ghostMaterial(o.kind, color) : vp.bodyMaterial(o.kind, color);
    }
    vp.requestRender();
  }

  fit(only = null) {
    const vp = this.app.vp;
    const box = new THREE.Box3();
    this.group.updateMatrixWorld(true);
    for (const o of this.objs) if (!only || o.id === only) box.expandByObject(o.mesh);
    if (!box.isEmpty()) vp.fitBox(box);
  }

  render() {
    const p = this.panel;
    const { A, B, bodies: bd, features: fd } = this.res;
    const words = (k) => ({ added: 'Added', removed: 'Removed', changed: 'Changed' }[k]);
    const bodyRows = ['added', 'removed', 'changed'].flatMap((k) => bd[k].map((r) => ({ key: `b:${r.id}`, id: r.id, sev: 'info', text: `${words(k)}: ${r.name}` })));
    const featRows = ['added', 'removed', 'changed'].flatMap((k) => fd[k].map((r) => ({ key: `f:${r.id}`, id: r.id, sev: 'info', text: `${words(k)}: ${r.name}` })));
    if (fd.rolled) featRows.push({ key: 'f:rolled', sev: 'info', text: `Steps rolled back at the end of the timeline: ${fd.rolled.from} in ${this.labelA}, ${fd.rolled.to} in ${this.labelB}` });
    for (const pr of fd.params || []) featRows.push({ key: `p:${pr.name}`, sev: 'info', text: pr.from === null ? `Parameter added: ${pr.name} = ${pr.to}` : pr.to === null ? `Parameter removed: ${pr.name}` : `Parameter changed: ${pr.name} ${pr.from} → ${pr.to}` });
    const seg = h('div', { class: 'seg vh-mode', role: 'group', 'aria-label': 'Show' },
      ...[['overlay', 'Overlay'], ['side', 'Side by Side']].map(([k, w]) => h('button', { class: this.mode === k ? 'on' : '', 'aria-pressed': this.mode === k ? 'true' : 'false', onclick: () => { if (this.mode !== k) { this.mode = k; this.draw(true); this.render(); } } }, w)));
    const who = (e, label) => `${label}${e?.desc ? ` · ${e.desc}` : ''}`;
    const errs = A.errors + B.errors;
    const pickBody = (c) => {
      this.picked = c ? { id: c.id } : null;
      this.light();
      this.fit(c ? c.id : null);
    };
    const legend = this.mode === 'side'
      ? `${this.labelA} on the left, ${this.labelB} on the right. Green: added · Red: removed · Yellow: changed · Gray: the same.`
      : `${this.labelB} drawn, with ${this.labelA}'s changed and removed bodies see-through in red. Green: added · Yellow: changed · Gray: the same.`;
    fill(p.body,
      h('div', { class: 'tk-counts' }, h('span', null, `${this.name}: ${who(this.entryA, this.labelA)} → ${who(this.entryB, this.labelB)}`)),
      h('div', { class: 'drow' }, h('label', null, 'Show'), seg),
      hint(legend),
      errs ? hint(`${errs} timeline step${errs === 1 ? '' : 's'} failed to work out in these versions: what they make is not compared.`) : null,
      section(`BODIES · ${diffWords(bd, 'body', 'bodies')}`, bodyRows.length ? checkRows(bodyRows, { onPick: pickBody, selected: this.picked ? `b:${this.picked.id}` : null }).el : hint(`Every body is the same in both (${bd.same.length}).`)),
      section(`FEATURES · ${diffWords(fd, 'feature')}`, featRows.length ? checkRows(featRows).el : hint(`Every timeline step is the same in both (${fd.same.length}).`)),
      runSection(h('div', { class: 'btn-row' },
        button('Done', 'check', () => this.close(), false, 'End the comparison: the design comes back as it was', { primary: true }))));
  }

  /** Ends it: the two versions let go, the design back as it was. opts.panel: false (the panel closed itself). */
  close({ panel = true } = {}) {
    const app = this.app, vp = app.vp;
    if (app.versionCompare !== this) return;
    app.versionCompare = null;
    for (const off of this.off || []) off();
    for (const o of this.objs) vp.disposeObject(o.group);
    this.group?.removeFromParent();
    this.objs = [];
    for (const [k, v] of this.saved.shown) vp.groups[k].visible = v;
    const c = this.saved.cam;
    Object.assign(vp.nav, { yaw: c.yaw, pitch: c.pitch, roll: c.roll, freeQuat: c.freeQuat, dist: c.dist, orthoNow: c.orthoNow });
    vp.nav.target.copy(c.target);
    vp.nav.changed();
    vp.markSceneDirty();
    vp.requestRender();
    app.updateHint();
    if (panel) this.panel.hide();
  }
}

