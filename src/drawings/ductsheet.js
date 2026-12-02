// DRAWING: the takeoff's duct picked and fixed on a shop drawing's plan (0.69.0, update A: fixing issues in the 2D drawing space like
// working on plan views). A Duct Plan view is a live view of the takeoff, as a plan view is a view of the model: pointing
// at a piece lights it and says what it is (its number on the sheet, size, length, T= / B=), a click picks it, Tab steps
// to its whole line and to the line with all that hangs on it, Ctrl (or Shift) + click adds or takes away, a box dragged
// on the plan picks what is inside it (left to right) or what it touches (right to left). What is picked is TAKEOFF's
// own pick (its MODIFY, takeoff/modify.js): its PROPERTIES panel shows on the sheet and every change there is the same
// edit TAKEOFF makes - one undo step, the takeoff changed, the sheet, its labels and numbers drawn again. Delete (and
// DE) deletes it; the right-click gives the common fixes, some at the spot clicked (Split Here, Add Damper Here);
// Split and Add Accessory are clicked on the sheet; Move and Rotate open TAKEOFF with what is picked (update
// B2 brings them here). (0.70.0, update B1) the tools that draw and place duct run on the sheet itself: ducthost.js.
//
// Mixed into DrawingWorkspace (workspace.js); `this` is the workspace.
import { tempOn, shows, elemOf, catOf } from './temphide.js';
import { modelPieceIds } from '../takeoff/cuts.js';
import { toast, showMenu, tooltipAt, hideTooltip } from '../ui/dom.js';
import { targetAt, targetsInBox, litBy, shopPieceAt, pieceWords, hangerTargets } from './ductpick.js';
import { sameRef, resize, setElevation, setLength } from '../takeoff/edit.js';
import { sizeText } from '../takeoff/job.js';
import { rodText } from '../takeoff/hangers.js';
import { jointLength } from '../takeoff/cuts.js';
import { inchWords } from './shoppieces.js';
import { coarseItem, hangerPlanItems } from './ductplan.js';
import { DRAFT_KEYS } from './draftcmds.js';
import { ChordKeys } from '../ui/chords.js';
import { draftContext } from './draftmodify.js';

/** Inches as ft-in (a hanger's rod length in its tip). */
const ftInWords = (inches) => { const t = Math.round(inches); return `${Math.floor(t / 12)}'-${t % 12}"`; };

const SEL = '#1f7ac0', HOV = '#2f8fd8', TOOL = '#d9822b';   // the sheet's own picked / pointed-at colours (render.js), a tool's
const TIP_MS = 350;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();

/**
 * The two-letter keys on the sheet (0.69.0: DE, SL; 0.70.0, update B1: the tools that draw duct, and F2E;
 * 0.71.0, update B2: the MODIFY tools; the rest come with the updates that bring their tools). Each runs the sheet's
 * command, so the menus show the key.
 */
const run = (id) => (w) => w.app.runCommand(id);
/** (0.73.0) A MODIFY key both the duct and the drafting have: the drafting's tool when it is what the key acts on now. */
const either = (duct, draft) => (w) => (draftContext(w.app) ? w.app.runCommand(draft) : typeof duct === 'function' ? duct(w) : w.app.runCommand(duct));
export const SHEET_KEYS = {
  DE: { label: 'Delete', run: (w) => w.deleteSelection() },
  SL: { label: 'Split Element', run: either((w) => w.ductPointTool('split'), 'dw.dm.breakAt') },
  DT: { label: 'Duct', run: run('dw.duct') },
  DF: { label: 'Duct Fitting', run: run('dw.ductFitting') },
  DA: { label: 'Duct Accessory', run: run('dw.ductAccessory') },
  FD: { label: 'Flex Duct', run: run('dw.flex') },
  AT: { label: 'Air Terminal', run: run('dw.airDevice') },
  ME: { label: 'Mechanical Equipment', run: run('dw.unit') },
  F2E: { label: 'Fill Between Two Ends', run: run('dw.fill') },
  // (0.71.0, update B2) MODIFY keys
  // (0.73.0, update B4) each the drafting's too, when the drafting is picked (or nothing is and the DRAFT tab is up)
  MV: { label: 'Move', run: either('dw.move', 'dw.dm.move') },
  CO: { label: 'Copy', run: either('dw.copy', 'dw.dm.copy') },
  CC: { label: 'Copy', run: either('dw.copy', 'dw.dm.copy') },
  RO: { label: 'Rotate', run: either('dw.rotate', 'dw.dm.rotate') },
  MM: { label: 'Mirror - Pick Axis', run: either('dw.mirrorPick', 'dw.dm.mirrorPick') },
  DM: { label: 'Mirror - Draw Axis', run: either('dw.mirrorDraw', 'dw.dm.mirrorDraw') },
  AL: { label: 'Align', run: either('dw.align', 'dw.dm.align') },
  OF: { label: 'Offset', run: either('dw.offset', 'dw.dm.offset') },
  AR: { label: 'Array', run: either('dw.array', 'dw.dm.array') },
  TR: { label: 'Trim/Extend to Corner', run: either('dw.trimCorner', 'dw.dm.corner') },
  CS: { label: 'Create Similar', run: either('dw.createSimilar', 'dw.dm.similar') },
  PN: { label: 'Pin', run: either('dw.pin', 'dw.dm.pin') },
  UP: { label: 'Unpin', run: either('dw.unpin', 'dw.dm.unpin') },
  // (0.77.0, update D1) dimensions: DIM (DI is Measure since 0.73.0, as DIST; it waits for DIV already),
  // DCO, DBA, QDIM. DLI and DAL are left out: DL (Detail Line) and DA (Duct Accessory) would wait for them.
  DIM: { label: 'Dimension', run: run('dw.dim') },
  DCO: { label: 'Continue', run: run('dw.dimContinue') },
  DBA: { label: 'Baseline', run: run('dw.dimBaseline') },
  QDIM: { label: 'Quick Dimension', run: run('dw.quickDim') },
  // (0.80.0, update D4) DOR (DIMORDINATE; DO, Donut, waits for it) and DJL (DIMJOGLINE). DIMARC's DAR is left out
  // (DA, Duct Accessory, would wait for it), and DIMSPACE and DIMBREAK have no short name (DIM would wait for them)
  DOR: { label: 'Ordinate Dimension', run: run('dw.dimOrdinate') },
  DJL: { label: 'Jogged Linear', run: run('dw.dimJog') },
  // (0.75.0, update C2) Temporary Hide/Isolate and Thin Lines
  HH: { label: 'Hide Element', run: run('dw.tempHideElem') },
  HI: { label: 'Isolate Element', run: run('dw.tempIsoElem') },
  HC: { label: 'Hide Category', run: run('dw.tempHideCat') },
  IC: { label: 'Isolate Category', run: run('dw.tempIsoCat') },
  HR: { label: 'Reset Temporary Hide/Isolate', run: run('dw.tempReset') },
  TL: { label: 'Thin Lines', run: run('dw.thinLines') },
  // (0.72.0, update B3) drafting: DL, RP, SY, FR and PL, REC, POL, CI, EL, DO, PO, XL, RAY, SK, BH, BO, DIV
  ...Object.fromEntries(Object.entries(DRAFT_KEYS).map(([k, v]) => [k, { label: v.label, run: run(v.cmd) }])),
  // (0.78.0, update D2) TG (Tag) and EL (Spot Elevation); EL stays Ellipse on the DRAFT tab
  TG: { label: 'Tag', run: run('dw.tag') },
  // (0.79.0, update D3) Align Along a Line
  MLA: { label: 'Align Along a Line', run: run('dw.alignAlong') },
  // (0.81.0, update E1) MA on the duct (the drafting's Match Properties when drafting is what it acts on) and SA
  MA: { label: (w) => (draftContext(w.app) ? 'Match Properties' : 'Match Properties (Duct)'), run: either('dw.ductMatch', 'dw.dm.match') },
  SA: { label: 'Select All Instances', run: run('dw.selectAllInstances') },
  EL: { label: (w) => (w.app.tab === 'dwdraft' ? DRAFT_KEYS.EL?.label || 'Ellipse' : 'Spot Elevation'), run: (w) => w.app.runCommand(w.app.tab === 'dwdraft' ? DRAFT_KEYS.EL?.cmd || 'dw.dl.ellipse' : 'dw.spot') },
};
/** A first letter whose own key would get in the second's way (S opens the toolbox and takes what is typed next). */
const HOLD = new Set(['s']);

/** What a tool that needs TAKEOFF's 3D view is called, for the note TAKEOFF opens with (0.70.0: Move and Rotate only). */
const IN_3D = { startMove: 'Move' };

export const ductSheetMethods = {
  /** TAKEOFF's MODIFY (its picks, PROPERTIES, its edits) when the design has a takeoff, else null. */
  ductMod() {
    const tw = this.app.takeoffWs;
    return tw?.job && tw.mod ? tw.mod : null;
  },

  /**
   * The plan's pick targets and shop pieces as the sheet was last drawn: worked out once a redraw of the views (a new
   * viewData), not once a pointer move - the plan's signature is the whole takeoff written out.
   */
  ductTargets() {
    if (this._ductFor !== this.viewData) { this._ductFor = this.viewData; this._ductT = undefined; this._ductShop = undefined; }
    if (this._ductT === undefined) {
      const all = this.engine.pickOfTakeoff() || null;
      // (0.75.0) what Temporary Hide/Isolate leaves out of the sheet shown is neither pointed at nor picked
      const T = this.tempOf?.();
      if (all && tempOn(T)) {
        const P = this.engine.planOfTakeoff();
        const ids = P ? modelPieceIds(P.model) : null;
        this._ductT = all.filter((t) => shows(T, { elem: elemOf(t.item, ids), cat: catOf(t.item.kind), sys: t.item.sys || null }));
      } else this._ductT = all;
      // (0.91.0) the hangers a duct plan on this sheet shows: picked on the sheet as in TAKEOFF
      const hv = (this.sheet?.views || []).find((v) => v.type === 'plan' && (v.hangers === 'on' || v.hangers === 'lengths'));
      const HG = hv && this._ductT ? this.engine.hangersOfTakeoff() : null;
      if (HG) {
        const sc = hv.scale > 0 ? hv.scale : 1 / 48;
        const parts = HG.parts.filter((x) => !tempOn(T) || shows(T, { elem: null, cat: 'hanger', sys: x.sys || null }));
        this._ductT = [...this._ductT, ...hangerTargets(hangerPlanItems(parts, sc).items, { pad: 0.03 / sc })];
      }
    }
    return this._ductT;
  },
  ductShop() {
    if (this._ductFor !== this.viewData) { this._ductFor = this.viewData; this._ductT = undefined; this._ductShop = undefined; }
    if (this._ductShop === undefined) this._ductShop = this.engine.shopOfTakeoff() || null;
    return this._ductShop;
  },

  /** The duct plan under paper point q, inside its crop: { view, X, p (plan inches), data } or null. */
  planUnder(q) {
    const v = this.viewAt(q, 0);
    if (!v || v.type !== 'plan') return null;
    const d = this.viewData.get(v.id), X = this.xfs.get(v.id);
    if (!d?.plan || !Array.isArray(d.bbox) || !X) return null;
    const p = X.U(q), b = d.bbox;
    if (p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) return null;
    return { view: v, X, p, data: d };
  },

  /** The duct piece under paper point q: { view, X, p, data, target, key, ref } or null. */
  ductAt(q) {
    if (!this.ductMod()) return null;
    const pu = this.planUnder(q);
    if (!pu) return null;
    const T = this.ductTargets();
    const t = T && targetAt(T, pu.p, { tol: this.tolPaper / pu.X.s });
    return t ? { ...pu, target: t, key: t.key, ref: t.ref } : null;
  },

  /** The pointer over the sheet with nothing pressed: a duct piece under it lights and says what it is, else the sheet's own. */
  hoverAt(q, e) {
    const id = this.targetId(e.target);
    const it = id ? this.item(id) : null;
    this.lastClient = { x: e.clientX, y: e.clientY };
    // (0.70.0) over a connector shown (an end of what is picked or pointed at): drag it to connect it, click to draw on
    if ((!id || it?.kind === 'view') && this.hostConnHover(q, e)) return;
    const hit = !id || it?.kind === 'view' ? this.ductAt(q) : null;
    // a duct label pointed at lights the piece it names (its size, heights or length are that duct's)
    const lab = it?.kind === 'plabel' ? this.labelPiece(it.label) : null;
    const was = this.labelHov;
    this.labelHov = lab;
    this.setDuctHover(hit);
    this.setHover(hit ? null : id);
    if (hit) this.wrap.style.cursor = 'pointer';
    if (!hit && (lab?.target !== was?.target)) this.renderOverlay();
  },

  setDuctHover(hit) {
    const was = this.ductHov;
    const same = !!was && !!hit && was.key === hit.key && sameRef(was.ref, hit.ref);
    // a new piece under the pointer starts again at the fitting
    if (!same) this.ductLevel = 0;
    this.ductHov = hit || null;
    if (!hit) {
      if (was) { this.app.updateHint(''); hideTooltip(); this._tipFor = null; this.renderOverlay(); }
      return;
    }
    this.ductHint();
    this.ductTip(hit);
    if (!same) this.renderOverlay();
  },

  /** The status line while pointing at a piece (TAKEOFF's words). */
  ductHint() {
    const h = this.ductHov;
    if (!h || this.tool) return;
    const run = h.key.startsWith('run:');
    this.app.updateHint(run ? ['Click picks this fitting · Tab: the whole duct line · Ctrl+click adds it', 'Click picks the duct line · Tab: with all that hangs on it', 'Click picks the line and all that hangs on it · Tab: back to the fitting'][this.ductLevel || 0] : 'Click picks it · Ctrl+click adds it to what is picked');
  },

  /** What a piece pointed at is: { title, desc } - its number on this sheet and its name, its size, length, T= / B=. */
  ductWords(hit) {
    const mod = this.ductMod();
    if (!mod) return null;
    const t = hit.target;
    // (0.91.0) a hanger: what it is, its line, its rods
    if (hit.ref?.hanger) {
      const hp = mod.ws.hangerList?.find((x) => x.id === hit.ref.hanger);
      if (!hp) return { title: 'Hanger', desc: '' };
      const what = hp.type === 'trapeze' ? 'Trapeze hanger' : hp.type === 'band' ? 'Band hanger' : 'Strap hangers';
      const rods = hp.rods?.length ? `${hp.rods.length > 1 ? `${hp.rods.length} × ` : ''}${rodText(Math.max(...hp.rods.map((r) => r.dia)))} rod, ${ftInWords(Math.max(...hp.rods.map((r) => r.len)))}` : '';
      return { title: `${hp.label} · ${what}`, desc: [`on ${hp.run}`, rods, hp.special ? 'past SMACNA\'s tables' : ''].filter(Boolean).join(' · ') };
    }
    const lv = (this.ductLevel || 0) > 0 ? mod.levelPicks({ key: hit.key, ref: hit.ref }, this.ductLevel) : null;
    const name = mod.nameOf({ key: hit.key, ref: lv?.length === 1 ? lv[0].ref : hit.ref });
    const shop = this.ductShop();
    let title = name, desc = '';
    if (lv && lv.length > 1) return { title: `${name}: ${lv.length} items`, desc: 'The line with all that hangs on it' };
    if (t.mid != null && shop) {
      const w = pieceWords(shopPieceAt(shop.pieces, t.mid, hit.p), { numbers: hit.data.numbers || {} });
      if (w) {
        if (w.no != null && !lv) title = `${w.no} · ${name}`;
        desc = [w.size, lv ? '' : w.len, w.top, w.bottom].filter(Boolean).join(' · ');
      }
    } else if (shop) {
      const part = shop.parts.find((x) => x.key === hit.key);
      if (part) desc = part.lines.join(' · ');
    }
    return { title: title.charAt(0).toUpperCase() + title.slice(1), desc };
  },

  /** The tooltip beside the pointer (after a moment on the same piece; the words follow a straight's cuts). */
  ductTip(hit) {
    const w = this.ductWords(hit);
    const sig = w ? `${w.title}|${w.desc}` : '';
    const c = this.lastClient;
    if (!w || !c) { hideTooltip(); this._tipFor = null; return; }
    if (sig === this._tipFor) { tooltipAt(c.x, c.y, w); return; }
    this._tipFor = sig;
    tooltipAt(c.x, c.y, w, { delay: TIP_MS });
  },

  /** The picks a click on a piece makes at the Tab level it is at. */
  ductLevelPicks(hit) {
    return this.ductMod().levelPicks({ key: hit.key, ref: hit.ref }, this.ductLevel || 0);
  },

  /** A click on a piece: it is picked (Ctrl / Shift: in when it is not, out when it is). The sheet's own picks let go. */
  ductClick(hit, add = false) {
    const mod = this.ductMod();
    if (!mod) return;
    const list = this.ductLevelPicks(hit);
    let next = list;
    if (add) {
      const allIn = list.every((p) => mod.isPicked(p));
      next = allIn ? mod.picks.filter((q) => !list.some((p) => p.key === q.key && sameRef(p.ref, q.ref))) : [...mod.picks, ...list.filter((p) => !mod.isPicked(p))];
    }
    // (the next pick starts at the fitting again: Tab is for one pick)
    this.ductLevel = 0;
    hideTooltip();
    if (this.sel.size) { this.sel.clear(); this.render(); }
    mod.setPicks(next);
    this.renderOverlay();
  },

  /** A box dragged on a duct plan: its duct picked (left to right: what is inside it; right to left: what it touches). */
  ductBox(b) {
    const mod = this.ductMod();
    const d = this.viewData.get(b.view), X = this.xfs.get(b.view);
    if (!mod || !d?.plan || !X) return;
    const p0 = X.U(b.q0), p1 = X.U(b.q);
    const T = this.ductTargets() || [];
    const got = targetsInBox(T, [p0[0], p0[1], p1[0], p1[1]], { crossing: b.q[0] < b.q0[0], clip: d.bbox });
    const list = [];
    for (const t of got) {
      const p = { key: t.key, ref: t.ref };
      if (!list.some((q) => q.key === p.key && sameRef(q.ref, p.ref))) list.push(p);
    }
    if (this.sel.size) { this.sel.clear(); this.render(); }
    mod.setPicks(b.add ? [...mod.picks, ...list.filter((p) => !mod.isPicked(p))] : list);
    this.renderOverlay();
  },

  /** What is picked of the duct lets go. */
  clearDuctPicks() {
    const mod = this.ductMod();
    if (mod?.picks.length) { mod.setPicks([]); this.renderOverlay(); }
  },

  /** Tab / Shift+Tab over a piece; the two-letter keys. true = handled. */
  ductKey(e) {
    const k = e.key;
    // (0.70.0) Ctrl+C copies the duct lines picked, Ctrl+V pastes them where the pointer is (TAKEOFF's)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && /^[cv]$/i.test(k) && !this.tool) {
      const mod = this.ductMod();
      if (mod && /c/i.test(k) && mod.picks.some((p) => p.ref.run)) { mod.copyPicked(); return true; }
      if (mod && /v/i.test(k) && this.app.takeoffClip?.runs?.length) { mod.startPaste(); return true; }
    }
    if (k === 'Tab' && this.ductHov && !this.tool) {
      const max = this.ductHov.key.startsWith('run:') ? 3 : 2;
      this.ductLevel = ((this.ductLevel || 0) + (e.shiftKey ? max - 1 : 1)) % max;
      this.ductHint();
      this.ductTip(this.ductHov);
      this.renderOverlay();
      return true;
    }
    return this.sheetKey(e);
  },

  /**
   * The two-letter keys (SHEET_KEYS), and F2E: the letters typed within a moment of each other run it. A
   * first letter whose own key is a sheet tool (D Dimension, T Text) starts it as always, and the next letter puts it
   * away again; S waits a moment before it opens the toolbox (the toolbox would take the second letter). (0.106.0) The
   * matcher is the shared one (src/ui/chords.js); this sheet gives it its table and what its hooks do.
   */
  chordKeys() {
    if (this._chords) return this._chords;
    const app = this.app;
    return (this._chords = new ChordKeys({
      table: SHEET_KEYS,
      host: this,
      hold: HOLD,
      say: (m) => app.updateHint(m),
      ownCommand: (low) => [...app.cmds.values()].find((c) => c.key === low && c.context === 'drawing' && (!c.enabled || c.enabled(app)))?.id || null,
      isActive: (id) => app.command?.id === id,
      cancel: () => app.cancelCommand(),
      pointerAt: () => app.pointerClient?.(),
      onHold: (at) => app.emit('toolbox', at),
      onHoldMiss: (prev, k) => {
        app.emit('toolbox', prev.at);
        const inp = document.querySelector('#toolbox input');
        if (inp) { inp.value = k; inp.dispatchEvent(new Event('input')); }
        return true;
      },
    }));
  },
  sheetKey(e) { return this.chordKeys().key(e); },

  // ================================================================== on the sheet
  /** The picked and pointed-at duct, lit on the plans of this sheet (overlay markup, paper inches). */
  ductMarkup() {
    const mod = this.ductMod();
    const sh = this.sheet;
    if (!mod || !sh) return '';
    const T = this.ductTargets();
    if (!T) return '';
    const lit = litBy(T, mod.picks);
    const idle = !this.tool && !this.drag && !this.box;
    const hov = this.ductHov && idle ? litBy(T, this.ductLevelPicks(this.ductHov)) : this.labelHov && idle ? litBy(T, [{ key: this.labelHov.key, ref: this.labelHov.ref }]) : new Set();
    if (!lit.size && !hov.size) return '';
    const k = 1 / (96 * this.zoom);
    let s = '';
    for (const v of sh.views) {
      if (v.type !== 'plan') continue;
      const d = this.viewData.get(v.id), X = this.xfs.get(v.id);
      if (!d?.plan || !Array.isArray(d.bbox) || !X) continue;
      const a = X.P([d.bbox[0], d.bbox[3]]), b = X.P([d.bbox[2], d.bbox[1]]);
      const cid = `dw-duct-clip-${v.id}`;
      let g = '';
      for (const t of hov) if (!lit.has(t)) g += itemMarkup(t.item, X, HOV, 1.8 * k, 0.1);
      for (const t of lit) g += itemMarkup(t.item, X, SEL, 2.4 * k, 0.16);
      if (!g) continue;
      s += `<clipPath id="${cid}"><rect x="${f4(a[0])}" y="${f4(a[1])}" width="${f4(b[0] - a[0])}" height="${f4(b[1] - a[1])}"/></clipPath><g clip-path="url(#${cid})" class="dw-duct-lit">${g}</g>`;
    }
    return s;
  },

  /** A right-click on a piece: it is picked (as a click), then its fixes and the plan view's own. */
  ductMenu(e, hit, q) {
    const mod = this.ductMod();
    // (a piece of what is picked - a fitting of a picked line - keeps the picks)
    const T = this.ductTargets() || [];
    const lit = litBy(T, mod.picks);
    if (![...lit].some((t) => t.key === hit.key && sameRef(t.ref, hit.ref))) this.ductClick(hit, false);
    hideTooltip();
    const items = mod.sheetItems(hit, { at: { x: e.clientX, y: e.clientY } });
    // (0.81.0, update E1) every piece like it; its size, height and system onto others
    items.push({ sep: true },
      { label: 'Select All Instances', icon: 'dw-select-all', submenu: () => [
        { label: 'Visible in View', key: 'SA', action: () => this.app.runCommand('dw.selectAllInstances') },
        { label: 'In Entire Project', action: () => this.app.runCommand('dw.selectAllInstancesProject') },
      ] },
      { label: 'Match Properties (Duct)', icon: 'dw-match-duct', key: 'MA', action: () => this.app.runCommand('dw.ductMatch') });
    const view = this.viewMenuItems(hit.view.id, { draw: false });
    if (view.length) items.push({ sep: true }, { head: 'Duct plan' }, ...view);
    void q;
    showMenu(items, { x: e.clientX, y: e.clientY });
  },

  /**
   * Split or Add Accessory clicked on the sheet (PROPERTIES' buttons, the MODIFY menu, SL): a click on a straight
   * duct where it goes. false: not one of these (TAKEOFF's 3D view does it).
   */
  ductPointTool(kind) {
    if (kind !== 'split' && kind !== 'accessory') return false;
    const mod = this.ductMod();
    if (!mod) { toast('There is no takeoff on this design\'s sheets to split', 'info', 3000); return true; }
    if (!this.sheet?.views.some((v) => v.type === 'plan')) { toast('This sheet has no duct plan: open a sheet with one', 'info', 3000); return true; }
    const w = this;
    const straightAt = (q) => { const hit = w.ductAt(q); return hit && hit.ref.kind === 'straight' ? hit : null; };
    const tool = {
      id: kind === 'split' ? 'dw.ductSplit' : 'dw.ductAccessory',
      hint: kind === 'split' ? 'Click on a straight duct where it splits (Esc stops)' : 'Click on a straight duct where the damper goes (Esc stops; its Type changes it after)',
      hit: null,
      move(q) { tool.hit = straightAt(q); w.wrap.style.cursor = tool.hit ? 'crosshair' : ''; },
      down() {},
      up(q, e) {
        const hit = straightAt(q);
        if (!hit) { toast('Click on a straight duct', 'info', 2000); return; }
        w.endTool();
        if (kind === 'split') mod.splitHere(hit.ref, hit.p);
        else mod.accessoryHere(hit.ref, hit.p, { at: { x: e.clientX, y: e.clientY } });
      },
      overlay() { return tool.hit ? w.crossMarkup(tool.hit) : ''; },
      cancel() { w.wrap.style.cursor = ''; },
    };
    this.clearHoverForTool();
    this.startTool(tool);
    this.hint(tool.hint);
    return true;
  },

  /** A mark across a straight at where it was pointed at (where it splits, where a damper goes). */
  crossMarkup(hit) {
    const mod = this.ductMod();
    const run = mod?.job?.runs.find((r) => r.id === hit.ref.run);
    const a = run?.pts[hit.ref.seg], b = run?.pts[hit.ref.seg + 1], size = run?.segs[hit.ref.seg]?.size;
    if (!a || !b || !size) return '';
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const t = Math.max(0, Math.min(L, (hit.p[0] - a[0]) * ux + (hit.p[1] - a[1]) * uy));
    const c = [a[0] + ux * t, a[1] + uy * t], hw = size.w / 2 + 2;
    const p0 = hit.X.P([c[0] - uy * hw, c[1] + ux * hw]), p1 = hit.X.P([c[0] + uy * hw, c[1] - ux * hw]);
    const k = 1 / (96 * this.zoom);
    return `<line x1="${f4(p0[0])}" y1="${f4(p0[1])}" x2="${f4(p1[0])}" y2="${f4(p1[1])}" stroke="${TOOL}" stroke-width="${f4(2.5 * k)}" stroke-linecap="round"/>`;
  },

  /** A press: the tooltip goes (what is pointed at stays lit). */
  ductTipOff() {
    hideTooltip();
    this._tipFor = null;
  },

  clearHoverForTool() {
    this.ductHov = null;
    this.labelHov = null;
    hideTooltip();
    this._tipFor = null;
  },

  /**
   * A tool that needs TAKEOFF's 3D view, asked for on the sheet (PROPERTIES' Move and Rotate): TAKEOFF opens with what is
   * picked, flown to, and the tool starts there.
   */
  async inTakeoff(fn, name, args = []) {
    const mod = this.ductMod();
    if (!mod) return;
    const picks = mod.picks.slice();
    const word = name === 'startMove' ? (args[1]?.turn ? 'Rotate' : args[0] ? 'Copy and Move' : 'Move') : IN_3D[name] || 'That tool';
    await this.app.setWorkspace('takeoff');
    const tw = this.app.takeoffWs;
    if (!tw?.active) return;
    if (picks.length) tw.mod.setPicks(picks, { fly: true });
    toast(`${word} is done in TAKEOFF's 3D view for now: what you picked on the sheet is picked here. The drawing's tab at the top takes you back to the sheet.`, 'info', 6000);
    fn();
  },

  /** The duct piece a duct label names: { key, ref, sp (its shop piece), target } or null. */
  labelPiece(L) {
    if (!L?.piece) return null;
    const shop = this.ductShop();
    const sp = shop?.pieces.find((x) => x.id === L.piece);
    const t = sp && (this.ductTargets() || []).find((x) => x.mid === sp.mid);
    return t ? { key: t.key, ref: t.ref, sp, target: t } : null;
  },

  /**
   * A size, T= / B= or length label retyped (ductlabels.js retypedLabel's ask): the duct it names changes in the takeoff,
   * one undo step (TAKEOFF's own edits): a size and T= / B= the stretch the label names (its run's duct of that size and
   * height on each side of it), a length the straight it is in (made in one piece). The label then says the takeoff's
   * words again (`also`: in the same step). -> the edit's result, or null (refused, said why).
   */
  ductFromLabel(it, ask) {
    const mod = this.ductMod();
    const L = it.label, v = it.obj;
    const lp = this.labelPiece(L);
    const run = lp?.ref?.run ? mod?.job?.runs.find((r) => r.id === lp.ref.run) : null;
    if (!mod || !run) { toast('That label names no duct of the takeoff any more', 'info', 3500); return null; }
    const r = lp.ref, n = run.segs.length;
    const s0 = r.kind === 'straight' || r.kind === 'joint' ? r.seg : r.kind === 'elbow' ? r.vtx - 1 : r.kind === 'transition' || r.kind === 'offset' ? r.vtx : r.which === 'end' ? n - 1 : 0;
    if (!run.segs[s0]) return null;
    // the stretch: the run's duct of its size (and, for heights, its height) on each side of the piece
    const stretch = (withZ) => {
      const same = (i) => sizeText(run.segs[i].size) === sizeText(run.segs[s0].size) && (!withZ || Math.abs((run.segs[i].z ?? 0) - (run.segs[s0].z ?? 0)) < 0.25);
      let a = s0, b = s0;
      while (a > 0 && same(a - 1)) a--;
      while (b < n - 1 && same(b + 1)) b++;
      const out = [];
      for (let i = a; i <= b; i++) out.push({ run: run.id, kind: 'straight', seg: i });
      return out;
    };
    // a length: the straight it is in, made in one piece, or its last piece (what is left after its full joints); a full
    // joint is the joint's length (the straight's whole length is set in PROPERTIES)
    let lenEdit = null;
    if (ask.len != null) {
      const shop = this.ductShop();
      const cuts = (shop?.pieces || []).filter((x) => x.mid === lp.sp.mid);
      if (r.kind !== 'straight' || lp.sp.kind !== 'straight') { toast('Only a straight\'s length changes from its label: a fitting\'s length is set in PROPERTIES', 'info', 4000); return null; }
      const joint = jointLength(mod.job, mod.ws.std);
      const k = Number(String(lp.sp.id).split('@')[1] ?? 0);
      if (cuts.length > 1 && k !== cuts.length - 1) { toast(`A full joint is ${inchWords(joint)} long: change the straight's last piece, or its whole length in PROPERTIES > Length`, 'info', 5000); return null; }
      if (cuts.length > 1 && ask.len > joint + 1e-6) { toast(`A piece is at most a joint long (${inchWords(joint)}): set the straight's whole length in PROPERTIES > Length`, 'info', 5000); return null; }
      const pc = mod.pieceOf(r);
      const cur = pc ? Math.hypot(pc.b[0] - pc.a[0], pc.b[1] - pc.a[1]) : 0;
      lenEdit = { cur, want: cur + (ask.len - (lp.sp.len || 0)) };
    }
    const sizeRefs = ask.size ? stretch(false) : [];
    const hRefs = ask.top != null || ask.bottom != null ? stretch(true) : [];
    const what = [ask.size ? 'size' : '', ask.bottom != null || ask.top != null ? 'height' : '', lenEdit ? 'length' : ''].filter(Boolean).join(' and ');
    const depth = (ask.size || run.segs[s0].size);
    const both = ask.top != null && ask.bottom != null;
    if (both && Math.abs(ask.top - ask.bottom - (depth.shape === 'round' ? depth.w : depth.d)) > 0.5) toast(`T= follows B= and the duct's depth (${sizeText(depth)})`, 'info', 4000);
    const label = `${what.charAt(0).toUpperCase()}${what.slice(1)} of ${run.id}${lenEdit ? ' straight' : ''}`;
    return mod.apply(label, (j) => {
      for (const x of sizeRefs) { const res = resize(j, x, ask.size); if (!res.ok) return res; }
      if (ask.bottom != null) { const res = setElevation(j, hRefs, ask.bottom, { at: 'bottom', std: mod.ws.std }); if (!res.ok) return res; }
      else if (ask.top != null) { const res = setElevation(j, hRefs, ask.top, { at: 'top', std: mod.ws.std }); if (!res.ok) return res; }
      if (lenEdit) { const res = setLength(j, r, lenEdit.want, { current: lenEdit.cur }); if (!res.ok) return res; }
      return { ok: true };
    }, {
      picks: () => mod.picks,
      // the label says the takeoff's words again
      also: () => {
        const o = v.plabels?.[it.labelId];
        if (!o) return;
        delete o.text; delete o.base;
        if (!Object.keys(o).length) delete v.plabels[it.labelId];
      },
    });
  },

  /** After an edit of the takeoff made from the sheet: the sheet drawn again (the takeoff, its labels and numbers). */
  ductEdited() {
    if (this.active) this.refresh({ recompute: true });
  },
};

/** One plan item lit: its outlines faintly filled, its lines drawn over in the colour. */
export function itemMarkup(it, X, color, w, fill) {
  // (0.82.0, update E2) on a duct plan drawn single line (X.band: workspace.js computeXfs) the piece is lit single line
  if (X?.band > 0) it = coarseItem(it, X.band);
  let d = '', fd = '';
  for (const ln of it.lines) {
    const q = ln.pts;
    for (let k = 0; k + 1 < q.length; k += 2) {
      const p = X.P([q[k], q[k + 1]]);
      d += `${k ? 'L' : 'M'}${f4(p[0])} ${f4(p[1])}`;
    }
  }
  for (const f of it.feet) {
    if (f.length < 3) continue;
    f.forEach((pt, i) => { const p = X.P(pt); fd += `${i ? 'L' : 'M'}${f4(p[0])} ${f4(p[1])}`; });
    fd += 'Z';
  }
  return (fd ? `<path d="${fd}" fill="${color}" fill-opacity="${fill}" stroke="none"/>` : '')
    + (d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f4(w)}" stroke-linejoin="round" stroke-linecap="round"/>` : '');
}
