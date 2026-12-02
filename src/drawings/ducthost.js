// DRAWING: TAKEOFF's duct tools run on a shop drawing's plan (0.70.0, update B1). A Duct Plan view
// is a live view of the takeoff (ductsheet.js), so the tools that draw and place duct in TAKEOFF (takeoff/place.js,
// modify.js, connectors.js: Duct, the DUCT tab's fittings, Add Fitting, Flex, Air Device, Unit, Extend, Add Branch,
// Paste, Fill Between Two Ends, a connector dragged onto another) run here as they are, on a host the sheet gives them:
//   - where the pointer is (TAKEOFF's planAt / hitAt / connectorAt): the plan under it, through its view's transform -
//     the one it worked in last when the pointer leaves it; x, y are pixels from the sheet's top left, as a canvas's
//   - what they draw while they run (drawLine / drawMark) and what the edit would make (the takeoff's showJob): drawn
//     over the plans in the tools' orange, the pieces the edit changes built from the takeoff as it would be (buildModel
//     of only those, planItems); the takeoff and its 3D view are not touched until the click
//   - the connectors: those of what is picked and pointed at, a free one an orange ring with a plus, as in TAKEOFF; a
//     press on one drags it (onto what it connects to, or the end stretches), a click draws on from it
//   - a bridge tool of the sheet's own (startTool) passes the presses, moves, let-gos and keys on to TAKEOFF's tool and
//     ends when it ends.
// Mixed into DrawingWorkspace (workspace.js); `this` is the workspace.
import { toast, showMenu } from '../ui/dom.js';
import { targetAt, litBy } from './ductpick.js';
import { sameRef } from '../takeoff/edit.js';
import { dragPlan } from '../takeoff/drag.js';
import { itemMarkup } from './ductsheet.js';
import { planItems } from './ductplan.js';
import { buildModel } from '../takeoff/geometry.js';
import { orderKeys, itemSig } from '../takeoff/engine.js';
import { legCue } from '../view/legcue.js';
import { cueSvg } from '../core/linecue.js';

const PPI = 96;
const TOOL = '#d9822b';                       // a tool's orange (ductsheet.js)
const RING = '#f08a24', RING_HOT = '#f5b77c', DOT = '#8a96a3';   // TAKEOFF's connectors (connectors.js)
const R_FREE = 8, R_DOT = 4;                  // screen pixels
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const hex = (c) => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : c || TOOL);

export const ductHostMethods = {
  // ================================================================== where the pointer is
  /** A pointer event as TAKEOFF's tools take it: x, y pixels from the sheet's top left. */
  hostInfo(e) {
    const r = this.wrap.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, e, button: e.button ?? 0 };
  },
  hostPaper(x, y) { const k = PPI * this.zoom; return [(x - this.pan[0]) / k, (y - this.pan[1]) / k]; },
  hostPx(q) { const k = PPI * this.zoom; return [this.pan[0] + q[0] * k, this.pan[1] + q[1] * k]; },

  /** Is there a duct plan on this sheet for a tool to run on? Said when there is not. */
  hostReady() {
    if (!this.ductMod()) { toast('There is no takeoff on this design\'s sheets to draw duct in', 'info', 3000); return false; }
    if (!this.sheet?.views.some((v) => v.type === 'plan')) { toast('This sheet has no duct plan: open a sheet with one (or put one on it: CREATE > Duct Plan)', 'info', 3500); return false; }
    return true;
  },

  /** The duct plan a tool works in at paper point q: the one under it, else the one it worked in last, else the first. */
  hostPlan(q) {
    const pu = q ? this.planUnder(q) : null;
    if (pu) { this._hostView = pu.view.id; return pu; }
    const sh = this.sheet;
    if (!sh) return null;
    const ok = (v) => v?.type === 'plan' && this.viewData.get(v.id)?.plan && Array.isArray(this.viewData.get(v.id)?.bbox) && this.xfs.get(v.id);
    const v = sh.views.find((x) => x.id === this._hostView && ok(x)) || sh.views.find(ok);
    if (!v) return null;
    const X = this.xfs.get(v.id);
    return { view: v, X, p: q ? X.U(q) : null, data: this.viewData.get(v.id), outside: true };
  },

  /** TAKEOFF's planAt on the sheet: the plan point (takeoff inches) under the pointer. */
  sheetPlanAt(x, y) {
    const q = this.hostPaper(x, y);
    const P = this.hostPlan(q);
    return P ? P.X.U(q) : null;
  },

  /** TAKEOFF's hitAt on the sheet: the duct piece under the pointer { key, ref, point } (skip: keys looked through). */
  sheetHitAt(x, y, { skip = null } = {}) {
    const pu = this.planUnder(this.hostPaper(x, y));
    if (!pu) return null;
    const T = this.ductTargets();
    const t = T && targetAt(T, pu.p, { tol: this.tolPaper / pu.X.s, skip });
    if (!t) return null;
    const z = t.item.z || [];
    return { key: t.key, ref: t.ref, point: [pu.p[0], pu.p[1], Number.isFinite(z[0]) && Number.isFinite(z[1]) ? (z[0] + z[1]) / 2 : 0], piece: -1 };
  },

  /** TAKEOFF's connectorAt on the sheet: the connector of `list` drawn nearest the pointer, within px. */
  sheetConnectorAt(x, y, list, { freeOnly = false, px = 14 } = {}) {
    const P = this.hostPlan(this.hostPaper(x, y));
    if (!P) return null;
    const b = P.data.bbox;
    let best = null, bd = px;
    for (const c of list || []) {
      if (freeOnly && !c.free) continue;
      // (only one the plan shows: inside its crop)
      if (Array.isArray(b) && (c.at[0] < b[0] || c.at[0] > b[2] || c.at[1] < b[1] || c.at[1] > b[3])) continue;
      const s = this.hostPx(P.X.P([c.at[0], c.at[1]]));
      const d = Math.hypot(s[0] - x, s[1] - y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  },

  /**
   * (0.71.0) A line of the plan's background (its walls, grids, the architecture) under the pointer, for Align and Mirror:
   * the nearest segment within reach, { a, b } in plan inches; null off the plan or the lines.
   */
  sheetBackLineAt(x, y) {
    const pu = this.planUnder(this.hostPaper(x, y));
    if (!pu) return null;
    const cv = pu.data.curves || {};
    const p = pu.p, tol = this.tolPaper / pu.X.s;
    let best = null, bd = tol;
    for (const set of [cv.back, cv.backDash]) {
      for (const pl of set || []) {
        for (let k = 0; k + 3 < pl.length; k += 2) {
          const a = [pl[k], pl[k + 1]], b = [pl[k + 2], pl[k + 3]];
          const u = [b[0] - a[0], b[1] - a[1]], L2 = u[0] * u[0] + u[1] * u[1];
          if (L2 < 1e-9) continue;
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / L2));
          const d = Math.hypot(p[0] - a[0] - u[0] * t, p[1] - a[1] - u[1] * t);
          if (d < bd) { bd = d; best = { a, b }; }
        }
      }
    }
    return best;
  },

  /** The pointer over the sheet itself, not over a panel or a dialog on it (TAKEOFF's overCanvas). */
  overSheet(info) {
    const e = info?.e;
    if (!e || typeof e.clientX !== 'number' || typeof document === 'undefined') return true;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return !el || (this.wrap.contains(el) && !el.closest?.('#dw-navbar'));
  },

  // ================================================================== what a tool draws, and what it would make
  sheetClearDraw() { this.hostLines = []; this.hostMarks = []; this.hostCues = []; this.hostDirty(); },
  /** (0.108.0) The drawing cue of the leg a tool is drawing: { a, b, prev, fmt } in plan inches; drawn on every plan through its own transform (hostMarkup). */
  sheetDrawCue(spec) { (this.hostCues ||= []).push(spec); this.hostDirty(); },
  sheetDrawLine(pts, { marks = true, color = null } = {}) {
    (this.hostLines ||= []).push({ pts: pts.map((p) => [p[0], p[1]]), color });
    if (marks) for (const p of pts) (this.hostMarks ||= []).push([p[0], p[1]]);
    this.hostDirty();
  },
  sheetDrawMark(p) { (this.hostMarks ||= []).push([p[0], p[1]]); this.hostDirty(); },

  /** Draw the overlay again at the next frame (many calls in one move draw once). */
  hostDirty() {
    if (this._hostFrame) return;
    if (typeof requestAnimationFrame === 'undefined') { this.renderOverlay(); return; }
    this._hostFrame = requestAnimationFrame(() => { this._hostFrame = 0; if (this.active) this.renderOverlay(); });
  },

  /**
   * TAKEOFF's showJob on the sheet: what the edit would make, drawn over the plan - the pieces it changes (new ones,
   * and those whose make-up differs from the takeoff's: a main a branch taps onto), built from the job as it would be.
   */
  sheetPreview(job) {
    if (!job) { if (this.hostPrev) { this.hostPrev = null; this.hostDirty(); } return; }
    const ws = this.app.takeoffWs;
    const base = ws?.job;
    if (!base) return;
    const built = new Set(ws.order.slice(0, ws.shown)), known = new Set(ws.order);
    const keys = new Set();
    for (const k of orderKeys(job)) {
      if (!known.has(k)) keys.add(k);
      else if (built.has(k) && itemSig(base, k) !== itemSig(job, k)) keys.add(k);
    }
    if (!keys.size) { this.hostPrev = null; this.hostDirty(); return; }
    try {
      const model = buildModel(job, { built: keys, standards: ws.std || {} });
      this.hostPrev = planItems(model);
    } catch (e) {
      console.warn(e);
      this.hostPrev = null;
    }
    this.hostDirty();
  },

  hostClear() { this.hostLines = []; this.hostMarks = []; this.hostCues = []; this.hostPrev = null; },

  /** Where the pins go: the middle of each picked line, air device, box or unit that is pinned (plan inches). */
  hostPins() {
    const mod = this.ductMod();
    const job = mod?.job;
    if (!job || !mod.picks.length) return [];
    const out = [];
    const seen = new Set();
    for (const p of mod.picks) {
      const r = p.ref;
      const key = r.run ? `run:${r.run}` : p.key;
      if (seen.has(key)) continue;
      seen.add(key);
      if (r.run) {
        const run = job.runs.find((x) => x.id === r.run);
        if (!run?.pinned) continue;
        const k = Math.floor((run.pts.length - 1) / 2), a = run.pts[k], b = run.pts[k + 1] || a;
        out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      } else {
        const x = r.terminal ? job.terminals.find((t) => t.tag === r.terminal) : r.vav ? job.vavs.find((v) => v.tag === r.vav) : r.equipment ? job.equipment.find((u) => u.tag === r.equipment) : null;
        if (x?.pinned && x.xy) out.push([x.xy[0], x.xy[1]]);
      }
    }
    return out;
  },

  /** Every connector of the takeoff as built (TAKEOFF's connectorList), worked out once a change. */
  hostConnList() {
    const mod = this.ductMod(), ws = this.app.takeoffWs;
    if (!mod || !ws?.job) return [];
    if (this._connFor !== ws.job || this._connCount !== ws.shown) { this._connFor = ws.job; this._connCount = ws.shown; this._conns = mod.connectorList(); }
    return this._conns;
  },

  /** The connectors shown on the sheet: those of what is picked and pointed at; a tool's own (a drag: every free one). */
  hostConns() {
    const mod = this.ductMod();
    if (!mod) return [];
    if (mod.tool) return mod.shownConnectors();
    const keys = new Set(mod.picks.map((p) => p.key));
    if (this.ductHov) keys.add(this.ductHov.key);
    if (mod.hoverConn) keys.add(mod.hoverConn.key);
    if (!keys.size) return [];
    return this.hostConnList().filter((c) => keys.has(c.key));
  },

  /** The overlay of a tool on the sheet's plans: what it would make, its line and points, the connectors. */
  hostMarkup() {
    const sh = this.sheet, mod = this.ductMod();
    if (!sh || !mod) return '';
    const prev = this.hostPrev || [], lines = this.hostLines || [], marks = this.hostMarks || [], cues = this.hostCues || [];
    const conns = this.hostConns();
    mod.connShown = conns;
    // (0.71.0) a pin on what is picked and pinned, at its middle
    const pins = this.hostPins();
    if (!prev.length && !lines.length && !marks.length && !conns.length && !pins.length && !cues.length) return '';
    const k = 1 / (PPI * this.zoom);
    const t = mod.tool;
    const hot = new Set([mod.hoverConn?.id, t?.target?.conn?.id, t?.src?.id, t?.a?.id, t?.b?.id].filter(Boolean));
    let s = '';
    for (const v of sh.views) {
      if (v.type !== 'plan') continue;
      const d = this.viewData.get(v.id), X = this.xfs.get(v.id);
      if (!d?.plan || !Array.isArray(d.bbox) || !X) continue;
      let g = '';
      for (const it of prev) g += itemMarkup(it, X, TOOL, 1.6 * k, 0.14);
      for (const ln of lines) {
        if (ln.pts.length < 2) continue;
        const dd = ln.pts.map((p, i) => { const q = X.P(p); return `${i ? 'L' : 'M'}${f4(q[0])} ${f4(q[1])}`; }).join('');
        g += `<path d="${dd}" fill="none" stroke="${hex(ln.color)}" stroke-width="${f4(1.6 * k)}" stroke-dasharray="${f4(5 * k)} ${f4(3 * k)}" stroke-linecap="round"/>`;
      }
      // (0.108.0) the cue of the leg being drawn, in the plan's frame (its X / Y are what level and plumb mean), drawn through the view
      for (const c of cues) {
        const bb = d.bbox, lc = legCue(c.a, c.b, { prev: c.prev, unitsPerPx: k / X.s, view: { min: [bb[0], bb[1]], max: [bb[2], bb[3]] }, fmt: c.fmt });
        g += cueMarkup(lc, X, k);
      }
      for (const m of marks) { const q = X.P(m); g += `<circle cx="${f4(q[0])}" cy="${f4(q[1])}" r="${f4(3.2 * k)}" fill="${TOOL}"/>`; }
      for (const c of conns) {
        const q = X.P([c.at[0], c.at[1]]);
        if (c.free) {
          const r = R_FREE * k, col = hot.has(c.id) ? RING_HOT : RING, a = r * 0.5;
          g += `<g class="dw-conn"><circle cx="${f4(q[0])}" cy="${f4(q[1])}" r="${f4(r)}" fill="#1d2329" fill-opacity="0.55" stroke="${col}" stroke-width="${f4(2.4 * k)}"/>`
            + `<path d="M${f4(q[0] - a)} ${f4(q[1])}H${f4(q[0] + a)}M${f4(q[0])} ${f4(q[1] - a)}V${f4(q[1] + a)}" stroke="#fff" stroke-width="${f4(1.6 * k)}" stroke-linecap="round"/></g>`;
        } else g += `<circle cx="${f4(q[0])}" cy="${f4(q[1])}" r="${f4(R_DOT * k)}" fill="${DOT}"/>`;
      }
      for (const pp of pins) g += pinGlyph(X.P(pp), k);
      if (!g) continue;
      const a = X.P([d.bbox[0], d.bbox[3]]), b = X.P([d.bbox[2], d.bbox[1]]);
      const cid = `dw-host-clip-${v.id}`;
      s += `<clipPath id="${cid}"><rect x="${f4(a[0])}" y="${f4(a[1])}" width="${f4(b[0] - a[0])}" height="${f4(b[1] - a[1])}"/></clipPath><g clip-path="url(#${cid})" class="dw-host">${g}</g>`;
    }
    return s;
  },

  // ================================================================== the bridge: the sheet's tool for TAKEOFF's
  /** A TAKEOFF tool just started on the sheet (its wrapper, a connector's press): the sheet's tool passes the pointer on. */
  hostStart() {
    const mod = this.ductMod();
    const t = mod?.tool;
    if (!t || this.tool?.hostOf === t) return;
    const w = this;
    const hintNow = this.app.ui?.hint?.textContent || '';
    // (the cursor a TAKEOFF tool asks for, on the sheet)
    const mirror = () => { w.wrap.style.cursor = mod.vp?.dom?.style?.cursor || 'crosshair'; };
    const bridge = {
      id: `dw.host.${t.kind || 'tool'}`,
      hint: t.hintText || hintNow,
      hostOf: t,
      hostKeys: true,
      // (a connector's drag, a piece's drag start pressed)
      press: t.kind === 'connect-drag' ? { x0: t.x0, y0: t.y0, manip: true } : t.kind === 'piece-drag' ? { manip: true } : null,
      down(q, e) {
        const info = w.hostInfo(e);
        bridge.press = mod.tool?.pointerDown?.(info) ? { x0: info.x, y0: info.y, manip: true } : { x0: info.x, y0: info.y };
      },
      move(q, e) {
        if (!mod.tool) return;
        mod.pointerMove(w.hostInfo(e));
        mirror();
      },
      up(q, e) {
        const info = w.hostInfo(e);
        const pr = bridge.press;
        bridge.press = null;
        mod.pressed = null;
        if (pr?.manip) { mod.tool?.up?.(info); return; }
        if (!pr || Math.hypot(info.x - pr.x0, info.y - pr.y0) > 5) return;
        mod.click(info);
      },
      // its own keys (Enter, Backspace, a length typed); Esc is the sheet's (it ends the tool)
      key(e) { const tt = mod.tool; return !!(tt && e.key !== 'Escape' && tt.key?.(e)); },
      enter() { const tt = mod.tool; if (tt?.key) tt.key({ key: 'Enter', preventDefault() {} }); else mod.endTool(); },
      cancel() { if (mod.tool === t) mod.endTool(); w.hostClear(); w.wrap.style.cursor = ''; },
    };
    this.clearHoverForTool();
    this.startTool(bridge);
    mirror();
  },

  /** TAKEOFF's tool ended (done, Esc, or another started): so does the sheet's. */
  hostEnded(t) {
    this.hostClear();
    this.wrap.style.cursor = '';
    if (this.tool?.hostOf === t) this.endTool();
    else this.hostDirty();
  },

  /** A right-click while a TAKEOFF tool runs on the sheet: finish it where it can be, or cancel it (TAKEOFF's). */
  hostMenu(e) {
    const mod = this.ductMod();
    const t = mod?.tool;
    if (!t) return false;
    showMenu([
      ...(t.key ? [{ label: 'OK', icon: 'check', action: () => { t.key({ key: 'Enter', preventDefault() {} }); } }] : []),
      { label: 'Cancel', icon: 'close', action: () => mod.endTool() },
    ], { x: e.clientX, y: e.clientY });
    return true;
  },

  // ================================================================== connectors with no tool running
  /** The pointer over a connector shown (no tool): its hint, the grab; true when it is over one. */
  hostConnHover(q, e) {
    const mod = this.ductMod();
    if (!mod || this.tool) return false;
    const info = this.hostInfo(e);
    // (where the pointer is, for a paste: Ctrl+V puts the copies there)
    mod.lastXY = [info.x, info.y];
    mod.connShown = this.hostConns();
    if (!mod.connShown.length) { if (mod.hoverConn) { mod.hoverConn = null; this.hostDirty(); } return false; }
    const over = mod.connectorHover(info);
    if (over) { this.wrap.style.cursor = 'grab'; this.ductTipOff(); }
    return over;
  },

  /**
   * (0.71.0, update B2) A press on the piece picked (one pick, lit under the pointer): moved a few pixels, it is dragged
   * as in TAKEOFF (drag.js: a straight sideways, an end along its line, a fitting along its duct, a line, a box or an air
   * device anywhere, a distance typed takes the drag's way); let go without a move, it is a click (it picks).
   */
  hostPieceDown(q, e) {
    const mod = this.ductMod();
    if (!mod || this.tool || e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey || mod.picks.length !== 1) return false;
    const hit = this.ductAt(q);
    if (!hit) return false;
    const pick = mod.picks[0];
    const lit = litBy(this.ductTargets() || [], [pick]);
    if (![...lit].some((t) => t.key === hit.key && sameRef(t.ref, hit.ref))) return false;
    const plan = mod.job && dragPlan(mod.job, pick.ref);
    if (!plan) return false;
    const info = this.hostInfo(e);
    const z = hit.target?.item?.z || [0, 0];
    mod.pressed = { hit: { key: hit.key, ref: hit.ref, point: [hit.p[0], hit.p[1], (z[0] + z[1]) / 2] }, pick, plan, x0: info.x, y0: info.y, z: (z[0] + z[1]) / 2 };
    const w = this;
    const press = {
      id: 'dw.host.press',
      move(q2, e2) { if (mod.pressed) mod.pieceMove(w.hostInfo(e2)); },
      up() { mod.pressed = null; w.endTool(); w.ductClick(hit, false); },
      cancel() { mod.pressed = null; },
    };
    this.startTool(press);
    this.wrap.style.cursor = 'grab';
    return true;
  },

  /** (0.71.0) The arrow keys with duct picked and nothing of the sheet's: it moves 1" on the paper's way (Shift: 1'). */
  hostNudge(e) {
    const mod = this.ductMod();
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!mod || !dir || !mod.picks.length || this.tool || this.sel.size) return false;
    const P = this.hostPlan(null);
    if (!P) return false;
    const o = P.X.U([0, 0]), v = P.X.U(dir);
    const u = [v[0] - o[0], v[1] - o[1]], L = Math.hypot(u[0], u[1]);
    if (L < 1e-12) return false;
    const step = e.shiftKey ? 12 : 1;
    mod.nudgePicked([(u[0] / L) * step, (u[1] / L) * step]);
    return true;
  },

  /** A press on a connector shown (no tool): its drag (TAKEOFF's connectorDown). true: the press is taken. */
  hostConnDown(q, e) {
    const mod = this.ductMod();
    if (!mod || this.tool || e.button !== 0 || !mod.hoverConn) return false;
    const info = this.hostInfo(e);
    mod.connShown = this.hostConns();
    if (!mod.connectorDown(info)) return false;
    this.hostStart();
    return true;
  },
};

/** The pin, at paper point q: a round head on a short needle, in the sheet's selection blue. */
function pinGlyph(q, k) {
  const r = 4.5 * k, x = q[0] + 7 * k, y = q[1] - 9 * k;
  return `<g class="dw-pin"><line x1="${f4(x)}" y1="${f4(y)}" x2="${f4(x - 5 * k)}" y2="${f4(y + 8 * k)}" stroke="#1f7ac0" stroke-width="${f4(1.6 * k)}" stroke-linecap="round"/>`
    + `<circle cx="${f4(x)}" cy="${f4(y)}" r="${f4(r)}" fill="#1f7ac0" stroke="#fff" stroke-width="${f4(1.2 * k)}"/></g>`;
}

/** (0.108.0) A leg's cue (legcue.js, in plan inches) as SVG on the sheet: the lines and the symbols (cueSvg) and the length and angle as small labels. */
function cueMarkup(lc, X, k) {
  const P = (p) => X.P(p);
  const map = (cue) => ({
    ...cue,
    lines: cue.lines.map((l) => ({ ...l, pts: l.pts.map(P) })),
    glyph: cue.glyph ? { ...cue.glyph, at: P(cue.glyph.at) } : null,
  });
  let out = cueSvg(map(lc.cue), { k });
  if (lc.extra) out += cueSvg(map(lc.extra), { k });
  // the length and the angle in DRAWING's Dynamic Input boxes (#dw-dyn.split .dd-part: the theme's panel, its accent border; app.css
  // .dw-cue-word), sized in screen pixels like them
  const word = (at, text, role) => {
    if (!at || !text) return '';
    const q = P(at), w = (text.length * 6.6 + 16) * k, hh = 20 * k;
    return `<g class="cue-word dw-cue-word" data-role="${role}"><rect x="${f4(q[0] - w / 2)}" y="${f4(q[1] - hh / 2)}" width="${f4(w)}" height="${f4(hh)}" rx="${f4(4 * k)}" stroke-width="${f4(k)}"/>`
      + `<text x="${f4(q[0])}" y="${f4(q[1] + 4 * k)}" font-size="${f4(11.5 * k)}" font-family="Segoe UI, system-ui, sans-serif" text-anchor="middle">${text}</text></g>`;
  };
  return out + word(lc.cue.length?.at, lc.words.length, 'length') + word(lc.cue.angle?.at, lc.words.angle, 'angle');
}
