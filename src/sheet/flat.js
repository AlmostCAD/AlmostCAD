// Flat pattern environment: shows the unfolded blank of a sheet metal body in place on its stationary face,
// with bend lines (up / down) and extents, an info card, and DXF export for the plasma table.
import * as THREE from 'three';
import { writeDXF } from '../io/dxf.js';
import { overkill, overkillWords, OVERKILL_TOL } from '../io/overkill.js';
import { host } from '../io/host.js';
import { h, toast, modal, iconEl } from '../ui/dom.js';
import { frameWindow } from '../ui/winframe.js';
import { STANDARDS } from './rules.js';
import { HEM_LABELS } from './hemgeom.js';

const TAU = Math.PI * 2;
const FLAT_COLORS = { up: 0x2fa84f, down: 0xd9622b, extent: 0x8a949e };

/** Sweep of a 2D arc segment (signed, |sweep| in (0, 2PI]). */
function sweep(seg) {
  let d = seg.a1 - seg.a0;
  if (seg.ccw !== false) { while (d <= 1e-12) d += TAU; while (d > TAU + 1e-12) d -= TAU; } else { while (d >= -1e-12) d -= TAU; while (d < -TAU - 1e-12) d += TAU; }
  return d;
}
/** Polyline points of a 2D loop segment. */
export function segPts(seg, n = 48) {
  if (seg.type === 'line') return [seg.a, seg.b];
  if (seg.type === 'polyline') return seg.pts;
  const d = sweep(seg);
  const k = Math.max(6, Math.ceil(n * Math.abs(d) / TAU));
  const out = [];
  for (let i = 0; i <= k; i++) { const a = seg.a0 + d * i / k; out.push([seg.c[0] + seg.r * Math.cos(a), seg.c[1] + seg.r * Math.sin(a)]); }
  return out;
}

// ------------------------------------------------------------------ DXF
/** Longest straight segment direction of the outline (for "align to X"). */
function longestEdgeAngle(outer) {
  let best = 0, ang = 0;
  for (const s of outer) {
    if (s.type !== 'line') continue;
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    if (L > best) { best = L; ang = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]); }
  }
  // fold to [-45, 45] degrees so the part keeps its general orientation
  while (ang > Math.PI / 4) ang -= Math.PI / 2;
  while (ang < -Math.PI / 4) ang += Math.PI / 2;
  return ang;
}

/** Is p inside the polygon pts (even-odd)? */
function inPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Distance from p to the polyline loop pts. */
function loopDist(p, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return d;
}
/** A point well inside the blank (on metal, clear of holes and edges): where the part mark goes. Pure. */
export function markPoint(outerPts, holePts = []) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of outerPts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  let best = null, bestD = -1;
  const N = 24;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const p = [minX + ((maxX - minX) * (i + 0.5)) / (N + 1), minY + ((maxY - minY) * (j + 0.5)) / (N + 1)];
    if (!inPoly(p, outerPts) || holePts.some((hp) => inPoly(p, hp))) continue;
    // clearance, the centre preferred a little on a tie (a mark in the middle reads best)
    const d = Math.min(loopDist(p, outerPts), ...holePts.map((hp) => loopDist(p, hp))) - 1e-3 * Math.hypot(p[0] - (minX + maxX) / 2, p[1] - (minY + maxY) / 2);
    if (d > bestD) { bestD = d; best = p; }
  }
  return best || [(minX + maxX) / 2, (minY + maxY) / 2];
}

/**
 * DXF of a flat pattern with what its clean-up did: {text, report} (src/io/overkill.js). opts: {align (rotate the
 * longest edge to X), origin ('min'|'none'), units ('in'|'mm'), bends, extents, notes (bend notes on TEXT), mark (the
 * part's name etched on ETCH), bendMarks (scribe ticks at each bend line's ends on ETCH), label (a line of text under the
 * part on TEXT), layers, version, tol}. Layers: OUTER_PROFILES, INTERIOR_PROFILES, BEND_UP, BEND_DOWN, BEND_EXTENTS,
 * ETCH, TEXT (standards.json dxf.layers; the same names as AlmostCAM's).
 */
export function flatToDXFReport(data, opts = {}) {
  const std = STANDARDS.dxf;
  const L = { ...std.layers, ...(opts.layers || {}) };
  const etch = { ...(std.etch || {}) };
  const rot = opts.align ? -longestEdgeAngle(data.outer) : 0;
  const c = Math.cos(rot), s = Math.sin(rot);
  const R2 = (p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  // bounding box after rotation
  let minX = Infinity, minY = Infinity;
  for (const seg of data.outer) for (const p of segPts(seg, 64)) { const q = R2(p); minX = Math.min(minX, q[0]); minY = Math.min(minY, q[1]); }
  const off = opts.origin === 'none' ? [0, 0] : [-minX, -minY];
  const scale = opts.units === 'mm' ? 25.4 : 1;
  const X = (p) => { const q = R2(p); return [(q[0] + off[0]) * scale, (q[1] + off[1]) * scale]; };
  const ents = [];
  const addSeg = (seg, layer, contour) => {
    if (seg.type === 'line') { ents.push({ type: 'LINE', layer, contour, a: X(seg.a), b: X(seg.b) }); return; }
    if (seg.type === 'polyline') { ents.push({ type: 'POLYLINE', layer, contour, pts: seg.pts.map(X), closed: false }); return; }
    const d = sweep(seg);
    const cc = X(seg.c), r = seg.r * scale;
    if (Math.abs(Math.abs(d) - TAU) < 1e-7) { ents.push({ type: 'CIRCLE', layer, contour, c: cc, r }); return; }
    let a0 = seg.a0 + rot, a1 = seg.a0 + d + rot;
    if (d < 0) [a0, a1] = [a1, a0];
    ents.push({ type: 'ARC', layer, contour, c: cc, r, start: (a0 * 180) / Math.PI, end: (a1 * 180) / Math.PI });
  };
  for (const seg of data.outer) addSeg(seg, L.outer.name, 'outer');
  data.holes.forEach((hole, i) => { for (const seg of hole) addSeg(seg, L.inner.name, `hole${i}`); });
  const bendList = opts.bends !== false ? data.bends || [] : [];
  for (const b of bendList) {
    ents.push({ type: 'LINE', layer: (b.up ? L.bendUp : L.bendDown).name, a: X(b.center[0]), b: X(b.center[1]) });
    if (opts.extents) {
      ents.push({ type: 'LINE', layer: L.extents.name, a: X(b.start[0]), b: X(b.start[1]) });
      ents.push({ type: 'LINE', layer: L.extents.name, a: X(b.end[0]), b: X(b.end[1]) });
    }
    if (opts.notes) {
      const m = X([(b.center[0][0] + b.center[1][0]) / 2, (b.center[0][1] + b.center[1][1]) / 2]);
      ents.push({ type: 'TEXT', layer: L.text.name, p: m, h: 0.125 * scale, text: bendNote(b) });
    }
  }
  // ETCH: scribe ticks where each bend line meets the edge (the brake operator lines the blade up on them)
  if (opts.bendMarks) {
    const len = (Number(etch.bendMarkLength) > 0 ? Number(etch.bendMarkLength) : 0.25);
    for (const b of data.bends || []) {
      const [p0, p1] = b.center;
      const Lb = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (!(Lb > 0)) continue;
      const k = Math.min(len, Lb / 2) / Lb;
      const q0 = [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k];
      const q1 = [p1[0] - (p1[0] - p0[0]) * k, p1[1] - (p1[1] - p0[1]) * k];
      ents.push({ type: 'LINE', layer: L.etch.name, a: X(p0), b: X(q0) });
      ents.push({ type: 'LINE', layer: L.etch.name, a: X(p1), b: X(q1) });
    }
  }
  // ETCH: the part's mark, inside the blank clear of holes; TEXT: a line under the part (information only)
  const hgt = (Number(etch.markHeight) > 0 ? Number(etch.markHeight) : 0.25) * scale;
  if (opts.mark && String(opts.mark).trim()) {
    const outerPts = data.outer.flatMap((seg) => segPts(seg, 32).map(X));
    const holePts = data.holes.map((hole) => hole.flatMap((seg) => segPts(seg, 32).map(X)));
    const p = markPoint(outerPts, holePts);
    ents.push({ type: 'TEXT', layer: L.etch.name, p: [p[0], p[1] - hgt / 2], h: hgt, text: String(opts.mark).trim(), align: 'center' });
  }
  if (opts.label && String(opts.label).trim()) ents.push({ type: 'TEXT', layer: L.text.name, p: [0, -2 * hgt], h: hgt, text: String(opts.label).trim() });
  const tol = (Number(opts.tol) > 0 ? Number(opts.tol) : Number(std.overkillTol) || OVERKILL_TOL) * scale;
  const clean = overkill(ents, { tol });
  const layers = Object.values(L).map((l) => ({ name: l.name, color: l.color ?? 7, linetype: l.linetype }));
  const text = writeDXF({ units: opts.units === 'mm' ? 'mm' : 'in', version: opts.version || std.version, layers, entities: clean.entities });
  return { text, report: clean.report };
}

/** DXF text for a flat pattern (flatToDXFReport's text; every export is cleaned up the same way). */
export function flatToDXF(data, opts = {}) {
  return flatToDXFReport(data, opts).text;
}

export function bendNote(b) {
  const ang = Math.round(b.angle * 10) / 10;
  const note = `${b.up ? 'UP' : 'DN'} ${ang}° R${Number(b.radius.toFixed(4))}`;
  // (0.102.0) a hem's fold says which hem it is (and which fold of a double hem or a rope's turn back)
  return b.hem ? `${note} ${hemWords(b)}` : note;
}

/** "FLAT HEM", "DOUBLE HEM FOLD 2", "ROPE HEM FOLD 2" (the turn back flat). */
export function hemWords(b) {
  const name = `${String(HEM_LABELS[b.hem] || b.hem).toUpperCase()} HEM`;
  return b.hem === 'double' || (b.hemFold || 1) > 1 ? `${name} FOLD ${b.hemFold || 1}` : name;
}

// ------------------------------------------------------------------ App integration
export function installFlatPattern(App) {
  const P = App.prototype;

  /**
   * Base id of a body (bodies split by later features get id~n); a linked copy's part (#88) has its component's part's
   * flat pattern.
   */
  P.flatKey = function (bodyId) { return String(this.bodyById?.(bodyId)?.mirror?.root || bodyId).split('~')[0]; };

  P.enterFlatPattern = async function (bodyId, faceItem = null) {
    if (this.mode === 'sketch') await this.exitSketchMode(true);
    await this.cancelCommand();
    const doc = this.doc;
    if (!doc.data.flatPatterns) doc.data.flatPatterns = {};
    const key = this.flatKey(bodyId);
    let rec = doc.data.flatPatterns[key];
    if (faceItem) {
      let ref = null;
      try { ref = await this.refFor(faceItem, doc.marker - 1); } catch { ref = null; }
      rec = { body: bodyId, stationary: ref ? { kind: 'face', sig: ref.sig } : null };
      doc.data.flatPatterns[key] = rec;
      doc.touch('flat');
    }
    if (!rec) { rec = { body: bodyId, stationary: null }; doc.data.flatPatterns[key] = rec; doc.touch('flat'); }
    this.setSelection([]);
    this.vp.setHover(null);
    this.hover = null;
    const nav = this.vp.nav;
    this._viewBeforeFlat = { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
    this._tabBeforeMode = this.tab;
    this.mode = 'flat';
    this.flat = { bodyId, key, data: null };
    this.renderToolbar();
    this.emit('mode', 'flat');
    await this.refreshFlat({ fit: true });
  };

  P.exitFlatPattern = async function () {
    if (this.mode !== 'flat') return;
    this.clearFlatDisplay();
    this.mode = 'model';
    this.flat = null;
    this.vp.groups.bodies.visible = true;
    this.vp.groups.sketch.visible = true;
    if (this._tabBeforeMode) this.tab = this._tabBeforeMode;
    this._tabBeforeMode = null;
    this.renderToolbar();
    if (this._viewBeforeFlat) { this.restoreView(this._viewBeforeFlat); this._viewBeforeFlat = null; }
    this.emit('mode', 'model');
    this.vp.markSceneDirty();
  };

  P.clearFlatDisplay = function () {
    const g = this.vp.groups.overlay;
    if (g) for (const c of [...g.children]) { g.remove(c); this.vp.disposeObject(c); }
    this._flatCard?.remove(); this._flatCard = null;
  };

  /** Recompute + redraw the flat pattern of the current body. */
  P.refreshFlat = async function ({ fit = false } = {}) {
    if (this.mode !== 'flat' || !this.flat) return;
    const doc = this.doc;
    const key = this.flat.key;
    const rec = doc.data.flatPatterns?.[key];
    // the body may have been renamed by a split: find the live id with the same base
    let bodyId = this.flat.bodyId;
    if (!this.vp.bodies.has(bodyId)) bodyId = [...this.vp.bodies.keys()].find((id) => this.flatKey(id) === key) || bodyId;
    let data;
    try {
      data = await this.kernel.call('flatPattern', { index: doc.marker - 1, bodyId, stationary: rec?.stationary || null, quality: this.prefs.meshQuality || 1 });
    } catch (e) {
      this.clearFlatDisplay();
      this.flat.data = null;
      this.showFlatCard(null, e.message || String(e));
      return;
    }
    this.flat.data = data;
    this.flat.bodyId = bodyId;
    this.drawFlat(data);
    this.showFlatCard(data);
    if (fit) {
      // look at the stationary face; keep "up" as close as possible to the current screen up
      const fr = data.frame;
      const cam = this.vp.nav.camera;
      const curUp = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
      let best = null;
      for (const c of [fr.x, fr.y, fr.x.map((v) => -v), fr.y.map((v) => -v)]) {
        const v = new THREE.Vector3(...c);
        const d = v.dot(curUp);
        if (!best || d > best.d) best = { v, d };
      }
      this.vp.nav.setView(new THREE.Vector3(...fr.n), best.v, { face: true });
      this.vp.fitAll();
    }
  };

  P.drawFlat = function (data) {
    const vp = this.vp;
    if (!vp.groups.overlay) {
      vp.groups.overlay = new THREE.Group();
      vp.groups.overlay.name = 'overlay';
      vp.scene.add(vp.groups.overlay);
    }
    this.clearFlatDisplay();
    vp.groups.bodies.visible = false;
    vp.groups.sketch.visible = false;
    const g = vp.groups.overlay;
    if (data.mesh) {
      const m = vp.makeBody({ id: '__flat', kind: 'sheet', mesh: data.mesh, name: 'Flat Pattern' });
      m.group.userData.flat = true;
      g.add(m.group);
    }
    const fr = data.frame;
    const lift = Math.max(vp.nav.dist * 2e-5, 1e-4);
    const to3 = (p) => [fr.o[0] + fr.x[0] * p[0] + fr.y[0] * p[1] + fr.n[0] * lift, fr.o[1] + fr.x[1] * p[0] + fr.y[1] * p[1] + fr.n[1] * lift, fr.o[2] + fr.x[2] * p[0] + fr.y[2] * p[1] + fr.n[2] * lift];
    const segs = (pairs) => pairs.flatMap(([a, b]) => [...to3(a), ...to3(b)]);
    const up = data.bends.filter((b) => b.up).map((b) => b.center);
    const dn = data.bends.filter((b) => !b.up).map((b) => b.center);
    const ext = data.bends.flatMap((b) => [b.start, b.end]);
    if (ext.length) g.add(vp.fatLines(segs(ext), FLAT_COLORS.extent, 1, { opacity: 0.8, renderOrder: 6 }));
    if (up.length) { const l = vp.fatLines(segs(up), FLAT_COLORS.up, 1.6, { dashed: true, dashSize: 0.25, gapSize: 0.12, renderOrder: 7 }); g.add(l); }
    if (dn.length) { const l = vp.fatLines(segs(dn), FLAT_COLORS.down, 1.6, { dashed: true, dashSize: 0.25, gapSize: 0.12, renderOrder: 7 }); g.add(l); }
    vp.markSceneDirty();
    vp.requestRender();
  };

  P.showFlatCard = function (data, error = null) {
    this._flatCard?.remove();
    const fmt = (v) => this.fmtLen(v);
    const rows = [];
    if (error) rows.push(h('div', { class: 'fc-err' }, iconEl('error'), h('span', null, error)));
    if (data) {
      const dec = (v) => this.fmtDec(v);
      rows.push(h('div', { class: 'fc-size' }, `${dec(data.size.w)} × ${dec(data.size.h)}`, h('span', { class: 'fc-frac' }, `  (${fmt(data.size.w)} × ${fmt(data.size.h)})`)));
      const r = data.rule || {};
      rows.push(h('div', { class: 'fc-sub' }, `${r.name || 'Sheet metal'} · T ${dec(r.T)} · K ${r.K}${Number.isFinite(r.hemD) ? ` · Hem deduction ${dec(r.hemD)}` : ''} · ${data.bends.length} bend${data.bends.length === 1 ? '' : 's'}`));
      if (data.bends.length) {
        // (0.102.0) a Hem column when a bend is a hem's fold
        const hems = data.bends.some((b) => b.hem);
        const hemCell = (b) => (b.hem ? `${HEM_LABELS[b.hem] || b.hem}${b.hem === 'double' || (b.hemFold || 1) > 1 ? ` ${b.hemFold || 1}` : ''}` : '');
        const tbl = h('table', { class: 'fc-bends' }, h('tr', null, h('th', null, '#'), h('th', null, 'Dir'), h('th', null, 'Angle'), h('th', null, 'Radius'), h('th', null, 'BA'), hems ? h('th', null, 'Hem') : null));
        data.bends.forEach((b, i) => tbl.append(h('tr', null, h('td', null, String(i + 1)), h('td', { class: b.up ? 'up' : 'dn' }, b.up ? 'UP' : 'DOWN'), h('td', null, this.fmtAng(b.angle)), h('td', null, this.fmtDec(b.radius)), h('td', null, this.fmtDec(b.ba)), hems ? h('td', null, hemCell(b)) : null)));
        rows.push(tbl);
      }
      for (const w of data.warnings || []) rows.push(h('div', { class: 'fc-warn' }, iconEl('warning'), h('span', null, w)));
    }
    const head = h('div', { class: 'fc-head' }, iconEl('sm-flat-pattern'), h('span', null, 'FLAT PATTERN'));
    const card = h('div', { class: 'flat-card' }, head, ...rows,
      h('div', { class: 'fc-legend' }, h('span', { class: 'lg up' }, 'Bend up'), h('span', { class: 'lg dn' }, 'Bend down')));
    this.ui.canvasWrap.append(card);
    frameWindow(card, head, { key: 'card', sizeKey: 'card:flat', minW: 220, minH: 80, wrap: true });
    this._flatCard = card;
  };

  /** Export the current (or given body's) flat pattern as DXF, with an options dialog. */
  P.exportFlatDXF = async function (bodyId = null) {
    let data = this.flat?.data;
    let name = 'Flat Pattern';
    if (bodyId || !data) {
      const id = bodyId || this.flat?.bodyId;
      if (!id) { toast('Open a flat pattern first', 'warn'); return; }
      const rec = this.doc.data.flatPatterns?.[this.flatKey(id)];
      try { data = await this.kernel.call('flatPattern', { index: this.doc.marker - 1, bodyId: id, stationary: rec?.stationary || null, mesh: false }); }
      catch (e) { toast(`Flat pattern: ${e.message}`, 'error'); return; }
    }
    const bid = bodyId || this.flat?.bodyId;
    const bname = bid ? this.doc.bodyState(bid)?.name : null;
    if (bname) name = `${bname} flat`;
    const std = STANDARDS.dxf;
    const o = { align: true, origin: 'min', units: 'in', bends: std.includeBends, extents: false, notes: std.includeNotes, mark: !!std.etch?.partMark, bendMarks: !!std.etch?.bendMarks };
    const markText = bname || name;
    const optsNow = () => ({ ...o, mark: o.mark ? markText : '' });
    const cleanRow = h('div', { class: 'fc-size dxf-clean' });
    const showClean = () => { cleanRow.textContent = overkillWords(flatToDXFReport(data, optsNow()).report, (v) => this.fmtLen(v)) || 'Clean-up: nothing drawn twice'; };
    const chk = (k, label) => { const cb = h('input', { type: 'checkbox' }); cb.checked = !!o[k]; cb.onchange = () => { o[k] = cb.checked; showClean(); }; return h('label', { class: 'chk-row' }, cb, h('span', null, label)); };
    const unitsSel = h('select', { class: 'inp' }, h('option', { value: 'in' }, 'Inches'), h('option', { value: 'mm' }, 'Millimeters'));
    unitsSel.onchange = () => { o.units = unitsSel.value; };
    const body = h('div', { class: 'dxf-opts' },
      h('div', { class: 'fc-size' }, `${this.fmtDec(data.size.w)} × ${this.fmtDec(data.size.h)} · ${data.holes.length} cutout${data.holes.length === 1 ? '' : 's'} · ${data.bends.length} bend${data.bends.length === 1 ? '' : 's'}`),
      chk('align', 'Rotate so the longest straight edge runs along X'),
      chk('bends', 'Bend lines (BEND_UP / BEND_DOWN layers)'),
      chk('extents', 'Bend extent lines'),
      chk('notes', 'Bend notes (UP/DN, angle, radius, hem) on TEXT'),
      chk('mark', `Part mark "${markText}" on ETCH`),
      chk('bendMarks', 'Bend scribe marks on ETCH'),
      h('div', { class: 'drow' }, h('label', null, 'Units'), unitsSel),
      cleanRow,
      (data.warnings || []).length ? h('div', { class: 'fc-warn' }, iconEl('warning'), h('span', null, data.warnings.join(' · '))) : null);
    showClean();
    modal({
      title: 'EXPORT FLAT PATTERN DXF', body, width: 440,
      buttons: [
        { label: 'Export', primary: true, action: async () => {
          const { text, report } = flatToDXFReport(data, optsNow());
          const path = await host.exportFile({ defaultName: `${name}.dxf`, data: text, filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }] });
          const words = overkillWords(report, (v) => this.fmtLen(v));
          if (path) toast(`Flat pattern DXF saved: ${path}${words ? `. ${words}` : ''}`, report.shared.length ? 'warn' : 'ok', words ? 6000 : 2500);
        } },
        { label: 'Cancel' },
      ],
    });
  };
}
