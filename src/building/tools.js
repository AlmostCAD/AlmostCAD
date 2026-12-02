// BUILDING's drawing tools (0.106.0, part B2): the tool host and the ten kinds (wall in three ways, door, window, floor in two,
// ceiling in two, roof, room, stair, grid line, level). One tool runs at a time. The host owns what every tool shares: the pointer on
// the level's plane, the snaps and their words (snaps.js), the value boxes at the cursor (ui/hud.js), the ghost from Live.preview, the
// drawing overlay (view/drawlayer.js), the option dialog (ui/dialog.js), Esc / Enter / Backspace / Space, and the one live step a
// finished action runs (`app.buildingLive.run`: Live + the design's log in ONE undo step). What a click means as a command is
// drawtools.js (through aitool.js's `plan`: the person and the AI make the same record).
//
//   const tools = new BuildingTools(ws)          ws: the BuildingWorkspace (made by it)
//   tools.start('wall' | 'wallRect' | 'wallPick' | 'door' | 'window' | 'floor' | 'floorRoom' | 'ceiling' | 'ceilingRoom' | 'roof' | 'room' | 'stair' | 'grid' | 'level')
//   tools.end()   tools.running -> the tool's id or null
//   tools.providers   [(p, tolIn, ctx) => { p, kind, word, feature? } | null]   snap providers: B6's sheet lines hang here (asked after the grid)
//   tools.pointerDown/Move/Up(info), tools.key(e)   the workspace calls them first; true = taken
import * as THREE from 'three';
import { toast, ask } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { HudBoxes } from '../ui/hud.js';
import { DrawLayer } from '../view/drawlayer.js';
import { COLORS } from '../view/viewport.js';
import * as D from './drawtools.js';
import { snapPoint, shortName, gridsOf, wallsOf, nearOnSegment } from './snaps.js';
import { MM_PER_IN } from './read.js';
import { SNAP_COLOR } from '../sheet/snap.js';
import { legCue, legTint, paintLeg3d, LEG_TINT_PX } from '../view/legcue.js';
import { cueAt } from '../view/linecue3d.js';

const { SAY } = D;
const DRAG_PX = 5;
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const sqFt = (in2) => Math.round(in2 / 144);

/** The tool ids, their dialog titles and icons (the ribbon, the palette and the tests read this one list). */
export const TOOL_KINDS = {
  wall: { title: 'WALL', icon: 'bd-wall' }, wallRect: { title: 'WALL', icon: 'bd-wall-rect' }, wallPick: { title: 'WALL', icon: 'bd-wall-pick' },
  door: { title: 'DOOR', icon: 'bd-door' }, window: { title: 'WINDOW', icon: 'bd-window' },
  floor: { title: 'FLOOR', icon: 'bd-floor' }, floorRoom: { title: 'FLOOR', icon: 'bd-floor-room' },
  ceiling: { title: 'CEILING', icon: 'bd-ceiling-sketch' }, ceilingRoom: { title: 'CEILING', icon: 'bd-ceiling' },
  roof: { title: 'ROOF', icon: 'bd-roof' }, room: { title: 'ROOM', icon: 'bd-room-add' }, stair: { title: 'STAIR', icon: 'bd-stair' },
  grid: { title: 'GRID LINE', icon: 'bd-gridline' }, level: { title: 'LEVEL', icon: 'bd-level' },
  move: { title: 'MOVE', icon: 'move-translate' }, copy: { title: 'COPY', icon: 'copy' }, rotate: { title: 'ROTATE', icon: 'move-rotate' },
};

export class BuildingTools {
  constructor(ws) {
    this.ws = ws;
    this.app = ws.app;
    this.vp = ws.vp;
    this.providers = [];
    this.tool = null;
    this.last = {};            // each kind's last option values (the tool remembers them, not the design)
    this.draw = new DrawLayer(this.vp, this.vp.groups.building, { name: 'building-draw' });
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.name = 'building-ghost';
    this.vp.groups.building.add(this.ghostGroup);
    this.hud = new HudBoxes(this.app, {
      onChange: () => { const t = this.tool; if (t?.snap) this.setCur(t.snap); this.refreshTool(); },
      onEnter: () => this.hudEnter(),
      onEscape: () => { this.vp.dom.focus(); this.esc(); },
    });
    this.press = null;
    this.frame = 0;
    this.token = 0;
  }

  get host() { return this.app.buildingLive; }
  get running() { return this.tool?.id || null; }
  get z() { return (this.ws.levelInfo()?.z ?? 0) + 1; }
  get O() { return this.ws.cur?.prepared?.origin || [0, 0, 0]; }
  get level() { return this.ws.level; }

  // ───────────── start and end ─────────────
  /** Starts a tool: the building must be there; the screen goes to the level's plan; the option dialog opens. */
  async start(id) {
    const kind = TOOL_KINDS[id];
    if (!kind) return false;
    if (!this.app.doc.data.building) { toast(SAY.needBuilding, 'info', 3000); return false; }
    this.end();
    await this.ws.settled();
    const live = await this.host.ensure();
    if (!live) { toast(SAY.needBuilding, 'info', 3000); return false; }
    if (!this.ws.cur || this.ws.cur.live !== live) this.ws.rebuildFromLive();
    if (id !== 'level' && this.ws.mode !== 'plan') this.ws.showPlan();
    if (!this.ws.cur) return false;
    const pctx = D.planCtx(live, this.level);
    const tool = MAKERS[id](this, pctx);
    tool.id = id;
    tool.pts = [];
    tool.cur = null;
    this.tool = tool;
    this.vp.dom.style.cursor = id === 'level' ? '' : 'crosshair';
    this.openDialog(tool, kind);
    this.say();
    this.vp.dom.focus?.();
    return true;
  }

  openDialog(tool, kind) {
    const dlg = new CommandDialog(this.app, { title: kind.title, icon: kind.icon, onOK: async () => { try { await this.finish(); } catch { return false; } this.end(false); return true; }, onCancel: () => { this.end(false); } });
    tool.dlg = dlg;
    tool.rows?.(dlg);
    dlg.info(tool.info);
    dlg.refresh();
  }

  /** The tool ends: its dialog, overlay, ghost, value boxes and cursor go; `closeDialog` false when the dialog is closing itself. */
  end(closeDialog = true) {
    const t = this.tool;
    this.tool = null;
    this.token++;
    if (this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; }
    this.hud.hide();
    this.clearGhost();
    this.draw.clear();
    this.press = null;
    if (t) {
      this.last[t.id] = t.remember?.() || this.last[t.id];
      t.onEnd?.();
      if (closeDialog && t.dlg?.el?.isConnected) t.dlg.close(true);
    }
    this.vp.dom.style.cursor = '';
    this.app.updateHint('');
    this.vp.requestRender();
  }

  // ───────────── the pointer ─────────────
  /** The pointer on the level's plane, snapped: { raw, p, kind, word } (plan inches from the zero), or null off the plane. */
  at(info, fromOverride = undefined) {
    const v = this.vp.framePoint(info.x, info.y, { o: [0, 0, this.z], n: [0, 0, 1] });
    if (!v) return null;
    const raw = [v.x, v.y];
    const live = this.host.live;
    if (!live) return null;
    const px = this.vp.nav.worldPerPixel(new THREE.Vector3(v.x, v.y, this.z));
    const tolIn = px * 8;
    const from = fromOverride !== undefined ? fromOverride : (this.tool?.from?.() || null);
    // (0.108.0) pxIn: the ease onto level / plumb through `from` (snaps.js) works in screen pixels
    const s = snapPoint({ ...this.sctx(tolIn), pxIn: px }, raw, { from, ortho: info.shift, off: info.alt && !this.tool?.altKeeps });
    return { ...s, raw, alt: !!info.alt };
  }
  sctx(tolIn = 6) {
    const live = this.host.live;
    return { elements: live.head.elements, levelId: this.tool?.snapLevel?.() || this.level, origin: this.O, tolIn, stepIn: this.ws.vp?.grid?.minor || 0.25, providers: this.providers };
  }

  /** The pointer's snapped point is kept; what the value boxes typed is applied over it (so typing again moves the point). */
  setCur(s) { const t = this.tool; t.snap = s; t.cur = t.adjust ? t.adjust(s) : s; }

  /** A tool that is still waiting for what to act on (Move, Copy, Rotate before the pick) leaves the pointer to the workspace (a click picks, a drag is a window). */
  get picking() { return !!this.tool?.picking?.(); }
  pointerDown(info) {
    if (!this.tool || info.button !== 0 || this.tool.id === 'level' || this.picking) return false;
    this.press = { x0: info.x, y0: info.y };
    try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ }
    return true;
  }
  pointerMove(info) {
    if (!this.tool || this.tool.id === 'level' || this.picking) return false;
    if (this.press) return true;
    this.pointer = { x: info.x, y: info.y };
    const s = this.at(info);
    if (s) this.setCur(s);
    this.refreshTool(info);
    return true;
  }
  pointerUp(info) {
    if (this.picking) return false;
    const pr = this.press;
    this.press = null;
    try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
    if (!this.tool || !pr || Math.hypot(info.x - pr.x0, info.y - pr.y0) > DRAG_PX) return !!this.tool;
    const s = this.at(info);
    if (s) this.setCur(s);
    this.click();
    return true;
  }

  /** The tool's cursor changed: overlay, boxes, hint and ghost are made again (one ghost a frame however fast the pointer goes). */
  refreshTool(info) {
    const t = this.tool;
    if (!t) return;
    this.draw.clear();
    t.leg = null;
    if (t.cur) t.paint?.(this.draw, t.cur);
    // (a point taken from the sheet: the lines it was taken from, in the sheet snap's green)
    for (const e of t.cur?.feature?.edges || []) this.draw.line(e.map((p) => [p[0], p[1], this.z]), { marks: false, color: SNAP_COLOR });
    const f = t.hudFields?.();
    // (0.108.0) the length box sits on the cue's dimension and the angle box on its arc, when the tool draws a leg
    let at = null;
    if (f && t.leg && f.length === 2) { const sp = cueAt(this.vp, (p) => [p[0], p[1], this.z], t.leg.cue); if (sp.length && sp.angle) at = [sp.length, sp.angle]; }
    if (f && this.pointer) this.hud.show(f, this.pointer.x, this.pointer.y, at); else this.hud.hide();
    this.say();
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.ghost(); });
  }

  /** What is picked changed (a tool that waits for its pick words it again). */
  picksChanged() { if (this.tool?.picking?.()) { this.say(); } else if (this.tool && this.tool.ready === false) this.say(); }

  say() {
    const t = this.tool;
    if (!t) return;
    this.app.updateHint(t.hint?.(t.cur) || '');
  }

  // ───────────── the ghost ─────────────
  clearGhost() {
    for (const c of [...this.ghostGroup.children]) { this.ghostGroup.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
    this.vp.requestRender();
  }
  async ghost() {
    const t = this.tool, live = this.host.live;
    if (!t || !live || !t.cur) return;
    const my = ++this.token;
    let res = null;
    try { res = t.build?.(D.planCtx(live, this.level, { preview: true })); } catch (e) { t.refused = e.message; res = null; }
    if (!res) { this.clearGhost(); return; }
    t.refused = null;
    let r;
    try { r = await live.preview(res.cmd); } catch { r = null; }
    if (my !== this.token || this.tool !== t) return;
    this.clearGhost();
    const bad = !r || !r.ok;
    t.ghostBad = bad ? (r?.message || '') : '';
    if (bad) { this.say(); return; }
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.preview, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    for (const e of r.elements) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(e.positions, 3));
      g.setIndex(new THREE.BufferAttribute(e.indices, 1));
      const m = new THREE.Mesh(g, mat);
      m.userData.noPick = true;
      m.renderOrder = 20;
      this.ghostGroup.add(m);
    }
    this.say();
    this.vp.requestRender();
  }

  /** A command's result as a ghost (Grips: a wall end pulled, a corner moved): the result, or null when a newer one took its place. */
  async showPreview(cmd) {
    const live = this.host.live;
    if (!live) return null;
    const my = ++this.token;
    let r;
    try { r = await live.preview(cmd); } catch { r = null; }
    if (my !== this.token) return null;
    this.clearGhost();
    if (!r || !r.ok) return r;
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.preview, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    for (const e of r.elements) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(e.positions, 3));
      g.setIndex(new THREE.BufferAttribute(e.indices, 1));
      const m = new THREE.Mesh(g, mat);
      m.userData.noPick = true;
      m.renderOrder = 20;
      this.ghostGroup.add(m);
    }
    this.vp.requestRender();
    return r;
  }

  // ───────────── what a finished action does ─────────────
  /** Runs one command through the live model (one undo step). false when it was refused (the words are toasted). */
  async commit(res) {
    const r = await this.host.run(res.cmd, res.label);
    if (!r.ok) { toast(r.message || 'It could not be made', 'error', 5000); return null; }
    return r;
  }
  click() { const t = this.tool; if (t?.cur) t.click?.(t.cur); }
  finish() { return this.tool?.finish?.(); }
  hudEnter() {
    this.vp.dom.focus();
    const t = this.tool;
    if (!t) return;
    if (t.hudTyped?.()) { t.click?.(t.cur); this.hud.hide(); } else t.finish?.();
  }
  esc() {
    const t = this.tool;
    if (!t) return;
    if (t.onEsc?.()) { this.refreshTool(); return; }
    if (t.pts.length || t.stage) { t.reset?.(); t.pts = []; t.stage = 0; this.hud.hide(); this.refreshTool(); return; }
    this.end();
  }

  /** A key on the canvas while a tool runs; true = taken. */
  key(e) {
    const t = this.tool;
    if (!t) return false;
    if (e.ctrlKey || e.metaKey) return false;
    if (e.key === 'Escape') { this.esc(); return true; }
    if (e.key === 'Enter') { if (t.hudTyped?.()) this.hudEnter(); else t.finish?.(); return true; }
    if (e.key === 'Backspace') { if (t.pts.length) { t.pts.pop(); this.hud.hide(); this.refreshTool(); } return true; }
    if (e.key === ' ' && t.space) { t.space(); this.refreshTool(); return true; }
    if (/^[0-9.]$/.test(e.key) && t.hudFields?.() && this.hud.active) { this.hud.focusWith(e.key); return true; }
    return false;
  }

  dispose() { this.end(); this.draw.dispose(); this.vp.groups.building.remove(this.ghostGroup); }
}

// ═════════════════════════════════════ the tools ═════════════════════════════════════
const lines = (T, pts, color, width) => T.draw.line(pts.map((p) => [p[0], p[1], T.z]), { marks: false, color, width });
const dot = (T, p) => T.draw.mark([p[0], p[1], T.z]);
const typeRows = (dlg, pctx, kind, last, id = 'type', label = 'Type') => {
  const list = D.typeOptions(pctx, kind);
  if (!list.length) return null;
  // the first two parts of a type's name fit the row ("Partition, 3 5/8" studs"); the whole name when two would read the same
  const short = list.map((t) => String(t.name || '').split(',').slice(0, 2).join(',').trim() || t.name);
  const clash = new Set(short).size !== short.length;
  return dlg.dropdown(id, label, list.map((t, i) => ({ value: t.id, label: clash ? t.name : short[i] })), list.find((t) => t.id === last)?.id || list[0].id);
};
const val = (dlg, id) => dlg.get(id)?.value;

function wallWords(T, pctx, id) { const r = pctx.head.elements[id]; return shortName(pctx.head.elements[r?.typeId]?.name || r?.wallType); }

// a tool that takes a run of clicks along lines: walls, stairs, grid lines. `kind` 'chain' | 'two'
function lineTool(T, pctx, { kindId, build, many, hintFirst, hintMore, info, rows, remember, afterRun, hudNames = ['Length', 'Angle'] }) {
  const t = {
    info, rows, remember,
    from: () => (t.pts.length ? t.pts[t.pts.length - 1] : null),
    hudFields() {
      if (!t.pts.length || !t.cur) return null;
      const p = t.cur.raw ? t.cur : t.cur;
      return [{ label: hudNames[0], value: T.ws.fmt.exact(t.cur.length ?? 0), kind: 'length' }, { label: hudNames[1], value: `${round(t.cur.angle ?? 0)} deg`, kind: 'angle' }];
    },
    hudTyped: () => T.hud.values().some((v) => v.typed && !v.bad),
    adjust(s) {
      const from = t.from();
      if (!from) return { ...s, length: 0, angle: 0 };
      // (0.108.0) a typed angle goes on the side the pointer is on; the Angle box and the hint say the arc's 0 to 180
      const h = D.hudPoint(from, s.p, T.hud.active ? T.hud.values() : [], { side: s.p[1] < from[1] ? -1 : 1 });
      const p = h.typed ? h.p : s.p;
      return { ...s, p, length: h.typed ? h.length : Math.hypot(s.p[0] - from[0], s.p[1] - from[1]), angle: D.arcAngle(from, p), typed: h.typed };
    },
    paint(draw, c) {
      for (const p of t.pts) dot(T, p);
      const pts = [...t.pts, c.p];
      if (pts.length > 1) {
        // (0.108.0) the drawing cue on the last leg: red / green when it is level / plumb, the symbols, the arc and the dimension
        const a = pts[pts.length - 2], b = c.p, tint = legTint(a, b);
        if (tint) { if (pts.length > 2) lines(T, pts.slice(0, -1)); lines(T, [a, b], parseInt(tint.slice(1), 16), LEG_TINT_PX); } else lines(T, pts);
        const k = T.vp.nav.worldPerPixel(new THREE.Vector3(b[0], b[1], T.z));
        const prev = pts.length > 2 ? [a[0] - pts[pts.length - 3][0], a[1] - pts[pts.length - 3][1]] : null;
        t.leg = legCue(a, b, { prev, unitsPerPx: k });
        paintLeg3d(draw, t.leg, { z: T.z, unitsPerPx: k, words: false });
      }
      dot(T, c.p);
    },
    build(ctx2) {
      if (!t.cur) return null;
      return build(t, ctx2, [...t.pts, t.cur.p]);
    },
    async click(c) {
      const p = c.p;
      if (t.pts.length && Math.hypot(p[0] - t.pts[t.pts.length - 1][0], p[1] - t.pts[t.pts.length - 1][1]) < 1) { toast(SAY.tooShort, 'info', 2000); return; }
      t.pts.push(p);
      T.hud.hide();
      if (!many && t.pts.length === 2) await t.finish();
      else if (many === 'closing' && t.pts.length > 2 && Math.hypot(p[0] - t.pts[0][0], p[1] - t.pts[0][1]) < 3) { t.pts.pop(); await t.finish(true); }
      else T.refreshTool();
    },
    async finish(closed = false) {
      if (t.pts.length < 2) return;
      let res;
      try { res = build(t, D.planCtx(T.host.live, T.level), t.pts, closed); } catch (e) { toast(e.message, 'error', 5000); return; }
      const pts = t.pts;
      t.pts = [];
      T.hud.hide();
      const r = await T.commit(res);
      if (r) afterRun?.(t, r, pts);
      T.draw.clear();
      T.clearGhost();
      T.refreshTool();
    },
    hint: (c) => (t.pts.length ? hintMore(t, c) : hintFirst(t, c)),
  };
  return t;
}

/** The engine's words for a room that does not close round `raw` (plan inches), or null. */
const gapWords = (T, raw) => {
  try { return (D.roomGapWords(D.planCtx(T.host.live, T.level), T.level, { x: (raw[0] + T.O[0]) * MM_PER_IN, y: (raw[1] + T.O[1]) * MM_PER_IN }) || '').replace(/ \(inches [^)]*\)$/, '') || null; } catch { return null; }
};
/** The snap's words lead the hint ("On the end of the Partition: click ..."), as TAKEOFF's do; nothing when nothing snapped. */
const lead = (c, text) => (c?.word && c.word !== 'here' ? `${c.word[0].toUpperCase()}${c.word.slice(1)}: ${text.replace(/^Click\b/, 'click')}` : text);
const lenWords = (T, c) => (c ? `${T.ws.fmt.exact(c.length ?? 0)} at ${Math.round(c.angle ?? 0)}°` : '');

/** Another file's tools (edit.js: Move, Copy, Rotate): each `(T, pctx) => tool`, the same shape as the drawing tools here. */
export const registerMakers = (makers) => Object.assign(MAKERS, makers);
const MAKERS = {
  // ───────────── WALL: chain ─────────────
  wall(T, pctx) {
    const L = T.last.wall || {};
    const levels = pctx.view.levels;
    const cur = levels.find((l) => l.id === T.level);
    const above = levels.filter((l) => l.elevationMm > (cur?.elevationMm ?? 0));
    const t = lineTool(T, pctx, {
      many: 'closing',
      info: 'Click each corner of the run. Face Out and Face In follow the direction you draw (walls drawn clockwise have Face Out outside).',
      rows(dlg) {
        typeRows(dlg, pctx, 'wall', L.type);
        dlg.dropdown('top', 'Height', [{ value: 'unconnected', label: 'Unconnected' }, ...above.map((l) => ({ value: l.id, label: `Up to ${l.name}` }))], L.top && (L.top === 'unconnected' || above.some((l) => l.id === L.top)) ? L.top : (above[0]?.id || 'unconnected'), { onChange: () => dlg.show('height', val(dlg, 'top') === 'unconnected') });
        dlg.value('height', 'Unconnected Height', { kind: 'length', expr: L.height || '10 ft' });
        dlg.show('height', val(dlg, 'top') === 'unconnected');
        dlg.dropdown('loc', 'Location Line', [{ value: 'center', label: 'Center' }, { value: 'face-out', label: 'Face Out' }, { value: 'face-in', label: 'Face In' }], L.loc || 'center');
        dlg.text('fire', 'Fire Rating', L.fire || '', { placeholder: '1 HR, 2 HR, none' });
        dlg.check('chain', 'Chain', L.chain !== false);
      },
      remember: () => ({ type: val(t.dlg, 'type'), top: val(t.dlg, 'top'), height: t.dlg.get('height')?.expr, loc: val(t.dlg, 'loc'), fire: val(t.dlg, 'fire'), chain: val(t.dlg, 'chain') }),
      build(tt, ctx2, pts, closed = false) {
        const d = tt.dlg;
        if (pts.length < 2) return null;
        const chain = val(d, 'chain') !== false;
        // (without Chain, each pair of clicks is a wall of its own: the run is the last two points)
        const use = chain ? pts : pts.slice(-2);
        return D.wallCmd(use, { type: val(d, 'type'), top: val(d, 'top'), heightIn: d.get('height')?.value, location: val(d, 'loc'), fire: String(val(d, 'fire') || '').trim() || undefined, closed: closed && chain && use.length >= 3, chain, O: [T.O[0], T.O[1]] }, ctx2);
      },
      hintFirst: (tt, c) => lead(c, "Click where the wall starts (a wall end, a grid crossing or a wall's face snaps); Esc stops"),
      hintMore: (tt, c) => lead(c, `${lenWords(T, c)} — click puts the next point; type a length (12'6) and Enter; Enter ends the chain; Shift holds it straight; Esc stops`),
    });
    // without Chain a click pair makes a wall at once
    const click = t.click;
    t.click = async (c) => {
      if (val(t.dlg, 'chain') === false && t.pts.length === 1) {
        t.pts.push(c.p);
        await t.finish();
        t.pts = [];
        return;
      }
      return click(c);
    };
    return t;
  },

  // ───────────── WALL: rectangle ─────────────
  wallRect(T, pctx) {
    const base = MAKERS.wall(T, pctx);
    const rectPts = (a, b) => D.rectOf(a, b);
    const t = {
      ...base,
      id: 'wallRect',
      // (0.108.0) the options are this tool's own dialog's: the wall's remember reads its own, which never opened)
      remember: () => { base.dlg = t.dlg; return base.remember(); },
      info: 'Click two opposite corners: four walls close round the rectangle.',
      from: () => null,
      hudFields: () => (t.pts.length && t.cur ? [{ label: 'Width', value: T.ws.fmt.exact(Math.abs(t.cur.p[0] - t.pts[0][0])), kind: 'length' }, { label: 'Height', value: T.ws.fmt.exact(Math.abs(t.cur.p[1] - t.pts[0][1])), kind: 'length' }] : null),
      hudTyped: () => T.hud.values().some((v) => v.typed && !v.bad),
      adjust(s) {
        if (!t.pts.length) return s;
        const v = T.hud.active ? T.hud.values() : [];
        const a = t.pts[0];
        const sx = (s.p[0] >= a[0] ? 1 : -1), sy = (s.p[1] >= a[1] ? 1 : -1);
        const w = v[0]?.typed && !v[0].bad ? v[0].value : Math.abs(s.p[0] - a[0]);
        const h = v[1]?.typed && !v[1].bad ? v[1].value : Math.abs(s.p[1] - a[1]);
        return { ...s, p: [a[0] + sx * w, a[1] + sy * h] };
      },
      paint(draw, c) { for (const p of t.pts) dot(T, p); if (t.pts.length) lines(T, [...rectPts(t.pts[0], c.p), t.pts[0]]); dot(T, c.p); },
      build(ctx2) { if (!t.pts.length || !t.cur) return null; return t.make(ctx2, t.pts[0], t.cur.p); },
      make(ctx2, a, b) {
        if (Math.abs(a[0] - b[0]) < 1 || Math.abs(a[1] - b[1]) < 1) throw new D.ToolRefusal(SAY.tooShort);
        const d = t.dlg;
        return D.wallCmd(rectPts(a, b), { type: val(d, 'type'), top: val(d, 'top'), heightIn: d.get('height')?.value, location: val(d, 'loc'), fire: String(val(d, 'fire') || '').trim() || undefined, closed: true, chain: true, O: [T.O[0], T.O[1]] }, ctx2);
      },
      async click(c) {
        if (!t.pts.length) { t.pts.push(c.p); T.hud.hide(); T.refreshTool(); return; }
        let res;
        try { res = t.make(D.planCtx(T.host.live, T.level), t.pts[0], c.p); } catch (e) { toast(e.message, 'info', 2000); return; }
        t.pts = [];
        T.hud.hide();
        await T.commit(res);
        T.draw.clear(); T.clearGhost(); T.refreshTool();
      },
      finish() { /* a rectangle ends at its second corner */ },
      hint: (c) => (t.pts.length ? `${c ? `${T.ws.fmt.exact(Math.abs(c.p[0] - t.pts[0][0]))} by ${T.ws.fmt.exact(Math.abs(c.p[1] - t.pts[0][1]))}` : ''} — click puts the opposite corner; type the width and Tab to the height; Esc stops` : lead(c, "Click one corner of the rectangle (a wall end, a grid crossing or a wall's face snaps); Esc stops")),
    };
    return t;
  },

  // ───────────── WALL: pick a line ─────────────
  wallPick(T, pctx) {
    const base = MAKERS.wall(T, pctx);
    const pickAt = (p) => {
      const sc = T.sctx(T.vp.nav.worldPerPixel(new THREE.Vector3(p[0], p[1], T.z)) * 10);
      let best = null;
      for (const g of gridsOf(sc)) { const n = nearOnSegment(p, g.a, g.b); if (n.d <= sc.tolIn && (!best || n.d < best.d)) best = { a: g.a, b: g.b, d: n.d, word: `grid line ${g.label}` }; }
      for (const w of wallsOf(sc)) {
        const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
        for (const side of [1, -1]) {
          const a = [w.a[0] + nx * side * w.t / 2, w.a[1] + ny * side * w.t / 2], b = [w.b[0] + nx * side * w.t / 2, w.b[1] + ny * side * w.t / 2];
          const n = nearOnSegment(p, a, b);
          if (n.d <= sc.tolIn && (!best || n.d < best.d)) best = { a, b, d: n.d, word: `the face of the ${w.name}` };
        }
      }
      return best;
    };
    const t = {
      ...base, id: 'wallPick',
      info: 'Point at a grid line or the face of a wall and click: a wall is drawn along its whole length.',
      from: () => null, hudFields: () => null, hudTyped: () => false, adjust: (s) => s,
      paint(draw, c) { const k = pickAt(c.raw); t.over = k; if (k) lines(T, [k.a, k.b]); },
      build(ctx2) { return t.over ? t.make(ctx2, t.over) : null; },
      make(ctx2, k) {
        const d = t.dlg;
        return D.wallCmd([k.a, k.b], { type: val(d, 'type'), top: val(d, 'top'), heightIn: d.get('height')?.value, location: val(d, 'loc'), fire: String(val(d, 'fire') || '').trim() || undefined, chain: true, O: [T.O[0], T.O[1]] }, ctx2);
      },
      async click(c) {
        const k = pickAt(c.raw);
        if (!k) { toast('Point at a grid line or the face of a wall', 'info', 2500); return; }
        let res;
        try { res = t.make(D.planCtx(T.host.live, T.level), k); } catch (e) { toast(e.message, 'error', 5000); return; }
        await T.commit(res);
        T.clearGhost(); T.refreshTool();
      },
      finish() {},
      hint: () => (t.over ? `On ${t.over.word} — click draws the wall along it; Esc stops` : 'Point at a grid line or the face of a wall to draw a wall along it; Esc stops'),
    };
    return t;
  },

  // ───────────── DOOR and WINDOW ─────────────
  door: (T, pctx) => openingTool(T, pctx, 'door'),
  window: (T, pctx) => openingTool(T, pctx, 'window'),

  // ───────────── ROOM ─────────────
  room(T, pctx) {
    const L = T.last.room || {};
    const t = {
      info: 'Click inside walls that close round a space: the room takes its edges from them.',
      rows(dlg) {
        dlg.text('number', 'Number', L.number || D.nextNumber(pctx, T.level));
        dlg.text('name', 'Name', L.name ?? 'Room');
      },
      remember: () => ({ number: null, name: val(t.dlg, 'name') }),
      from: () => null,
      paint(draw, c) { t.hit = D.roomHit(D.planCtx(T.host.live, T.level), c.raw, [T.O[0], T.O[1]]); if (t.hit.ok) lines(T, [...t.hit.outline, t.hit.outline[0]]); },
      build(ctx2) { return t.hit?.ok && t.cur && !D.roomHere(ctx2, t.cur.raw, [T.O[0], T.O[1]]) ? D.roomCmd(t.cur.raw, { number: String(val(t.dlg, 'number') || '').trim() || undefined, name: val(t.dlg, 'name'), O: [T.O[0], T.O[1]] }, ctx2) : null; },
      async click(c) {
        const ctx2 = D.planCtx(T.host.live, T.level);
        const hit = D.roomHit(ctx2, c.raw, [T.O[0], T.O[1]]);
        const here = D.roomHere(ctx2, c.raw, [T.O[0], T.O[1]]);
        if (here) { toast(`${[here.number, here.name].filter(Boolean).join(' ')} is here already: point at a space with no room`, 'info', 3000); return; }
        let res;
        try { res = D.roomCmd(c.raw, { number: String(val(t.dlg, 'number') || '').trim() || undefined, name: val(t.dlg, 'name'), O: [T.O[0], T.O[1]] }, ctx2); } catch (e) { toast(e.message, 'error', 3500); return; }
        if (!hit.ok) { toast(gapWords(T, c.raw) || 'The walls do not close this room: draw walls round it first', 'error', 5000); return; }
        const r = await T.commit(res);
        if (r) { t.dlg.get('number').value = D.nextNumber(D.planCtx(T.host.live, T.level), T.level); }
        T.clearGhost(); T.refreshTool();
      },
      finish() {},
      hint(c) {
        if (!c) return 'Click inside a space the walls close; Esc stops';
        const h = t.hit;
        const here = D.roomHere(D.planCtx(T.host.live, T.level), c.raw, [T.O[0], T.O[1]]);
        if (here) return `${[here.number, here.name].filter(Boolean).join(' ')} is here already: point at a space with no room; Esc stops`;
        if (h?.ok) return `${val(t.dlg, 'number')} ${val(t.dlg, 'name')}, ${sqFt(D.areaIn2(h.outline)).toLocaleString('en-US')} sq ft — click puts it there; Esc stops`;
        const g = gapWords(T, c.raw);
        return `${g || 'The walls do not close here: draw walls round the space first'}; Esc stops`;
      },
    };
    return t;
  },

  // ───────────── FLOOR and CEILING ─────────────
  floor: (T, pctx) => areaTool(T, pctx, { kind: 'floor', byRoom: false }),
  floorRoom: (T, pctx) => areaTool(T, pctx, { kind: 'floor', byRoom: true }),
  ceiling: (T, pctx) => areaTool(T, pctx, { kind: 'ceiling', byRoom: false }),
  ceilingRoom: (T, pctx) => areaTool(T, pctx, { kind: 'ceiling', byRoom: true }),

  // ───────────── ROOF ─────────────
  roof(T, pctx) {
    const L = T.last.roof || {};
    const t = areaTool(T, pctx, { kind: 'roof', byRoom: false });
    return t;
  },

  // ───────────── STAIR ─────────────
  stair(T, pctx) {
    const L = T.last.stair || {};
    const t = lineTool(T, pctx, {
      many: false,
      info: 'Click the foot of the stair, then its top: it rises to the level above.',
      rows(dlg) { dlg.value('width', 'Width', { kind: 'length', expr: L.width || `${D.DEFAULTS.stairIn} in` }); },
      remember: () => ({ width: t.dlg.get('width')?.expr }),
      hudNames: ['Length', 'Angle'],
      build(tt, ctx2, pts) {
        if (pts.length < 2) return null;
        if (!D.levelAbove(ctx2, T.level)) throw new D.ToolRefusal(SAY.noLevelAbove);
        return D.stairCmd(pts[0], pts[1], { widthIn: tt.dlg.get('width')?.value, O: [T.O[0], T.O[1]] }, ctx2);
      },
      hintFirst: (tt, c) => lead(c, 'Click the foot of the stair; Esc stops'),
      hintMore: (tt, c) => lead(c, `${lenWords(T, c)} — click puts the top of the stair there; type a length (12'6) and Enter; Shift holds it straight; Esc stops`),
    });
    const click = t.click;
    t.click = async (c) => {
      if (!D.levelAbove(D.planCtx(T.host.live, T.level), T.level)) {
        toast(SAY.noLevelAbove, 'info', 3000);
        return;
      }
      return click(c);
    };
    return t;
  },

  // ───────────── GRID LINE ─────────────
  grid(T, pctx) {
    const t = lineTool(T, pctx, {
      many: false,
      info: 'Click the two ends of the grid line. Leave the label empty for the next letter or number.',
      rows(dlg) { dlg.text('label', 'Label', nextGridLabel(pctx), { placeholder: 'A, B, 1, 2' }); },
      remember: () => ({}),
      build(tt, ctx2, pts) {
        if (pts.length < 2) return null;
        const lab = String(val(tt.dlg, 'label') || '').trim();
        return D.gridCmd(pts[0], pts[1], { label: lab || undefined, O: [T.O[0], T.O[1]] }, ctx2);
      },
      afterRun(tt) { tt.dlg.get('label').value = nextGridLabel(D.planCtx(T.host.live, T.level)); },
      hintFirst: (tt, c) => lead(c, 'Click where the grid line starts; Esc stops'),
      hintMore: (tt, c) => lead(c, `${lenWords(T, c)} — click puts the other end there; type a length and Enter; Shift holds it straight; Esc stops`),
    });
    return t;
  },

  // ───────────── LEVEL ─────────────
  level(T, pctx) {
    const nx = D.nextLevel(pctx.view);
    const t = {
      info: 'Type the name and the height of its floor above the project zero, then OK. A level sits above the highest one at first.',
      rows(dlg) {
        dlg.text('name', 'Name', nx.name);
        dlg.value('elev', 'Elevation', { kind: 'length', expr: T.ws.fmt.exact(nx.elevationIn) });
      },
      remember: () => ({}),
      from: () => null,
      async finish() {
        let res;
        try { res = D.levelCmd({ name: String(val(t.dlg, 'name') || '').trim(), elevationIn: t.dlg.get('elev').value }, D.planCtx(T.host.live, T.level)); } catch (e) { toast(e.message, 'error', 5000); throw e; }
        const r = await T.commit(res);
        if (!r) throw new Error('refused');
      },
      hint: () => 'Type the name and the elevation of the new level, then OK',
    };
    return t;
  },
};

/** The next free grid label: A, B, C ... then 1, 2, 3 ... when the letters run out of the last kind used. */
export function nextGridLabel(pctx) {
  const used = new Set();
  for (const id of pctx.view.order) { const n = pctx.view.info[id]; if (n.kind === 'grid') used.add(String(pctx.head.elements[id]?.label ?? '').toUpperCase()); }
  const last = [...used].filter(Boolean);
  const numeric = last.length > 0 && /^\d+$/.test(last[last.length - 1]);
  if (numeric) { let k = 1; while (used.has(String(k))) k++; return String(k); }
  let i = 0;
  for (;;) {
    const s = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26));
    if (!used.has(s)) return s;
    i++;
  }
}

// a door or a window: the wall under the pointer takes it
function openingTool(T, pctx, kind) {
  const L = T.last[kind] || {};
  const t = {
    info: `Point at a wall and click to put a ${kind} in it. Space puts it on the wall's other side.`,
    flip: false,
    rows(dlg) {
      typeRows(dlg, pctx, kind, L.type);
      dlg.text('mark', 'Mark', D.nextMark(pctx.view, kind));
      if (kind === 'window') dlg.value('sill', 'Sill', { kind: 'length', expr: L.sill || '3 ft' });
      else dlg.seg('swing', 'Swing', [{ value: 'type', label: 'Type' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], L.swing || 'type');
    },
    remember: () => ({ type: val(t.dlg, 'type'), sill: t.dlg.get('sill')?.expr, swing: val(t.dlg, 'swing') }),
    from: () => null,
    opts() {
      const d = t.dlg;
      return { type: val(d, 'type'), mark: String(val(d, 'mark') || '').trim() || undefined, sillIn: d.get('sill')?.value, swing: val(d, 'swing'), flip: t.flip };
    },
    paint(draw, c) {
      t.hit = D.wallHit(T.sctx(), c.raw, T.vp.nav.worldPerPixel(new THREE.Vector3(c.raw[0], c.raw[1], T.z)) * 6);
      if (t.hit) lines(T, [t.hit.a, t.hit.b]);
    },
    build(ctx2) { return t.hit && t.cur ? D.openingCmd(kind, t.hit, t.opts(), ctx2) : null; },
    space() { t.flip = !t.flip; },
    async click(c) {
      const hit = D.wallHit(T.sctx(), c.raw, T.vp.nav.worldPerPixel(new THREE.Vector3(c.raw[0], c.raw[1], T.z)) * 6);
      if (!hit) { toast(SAY.pickWall, 'info', 2500); return; }
      let res;
      try { res = D.openingCmd(kind, hit, t.opts(), D.planCtx(T.host.live, T.level)); } catch (e) { toast(e.message, 'error', 5000); return; }
      const r = await T.commit(res);
      if (r) { t.dlg.get('mark').value = D.nextMark(D.planCtx(T.host.live, T.level).view, kind); t.flip = false; }
      T.clearGhost(); T.refreshTool();
    },
    finish() {},
    hint() {
      const h = t.hit;
      if (!h) return `Point at a wall to put the ${kind} in; Esc stops`;
      const ctx2 = D.planCtx(T.host.live, T.level);
      const name = ctx2.head.elements[val(t.dlg, 'type')]?.name || kind;
      const w = D.typeWidthIn(ctx2, val(t.dlg, 'type')) ?? 36;
      const s = Math.max(w / 2, Math.min(h.len - w / 2, h.s));
      const from = s <= h.len / 2 ? `${T.ws.fmt.long(s)} from the start` : `${T.ws.fmt.long(h.len - s)} from the end`;
      return `${shortName(name)} in ${h.name}, ${from} — click puts it there; Space flips it; Esc stops`;
    },
  };
  return t;
}

// a floor, a ceiling or a roof: by a room, or by corners
function areaTool(T, pctx, { kind, byRoom }) {
  const L = T.last[kind] || {};
  const t = {
    stage: 0,
    info: byRoom ? `Click inside a room the walls close: the ${kind} takes its outline.` : `Click each corner of the ${kind}; click the first corner or press Enter to close it.`,
    rows(dlg) {
      if (kind !== 'roof') typeRows(dlg, pctx, kind, L.type);
      if (kind === 'ceiling') dlg.value('height', 'Height Above Level', { kind: 'length', expr: L.height || '9 ft' });
      if (kind === 'roof') dlg.value('rise', 'Rise per 12', { kind: 'scalar', expr: L.rise || String(D.DEFAULTS.roofRise) });
    },
    remember: () => ({ type: val(t.dlg, 'type'), height: t.dlg.get('height')?.expr, rise: t.dlg.get('rise')?.expr }),
    // a roof's corners snap to the walls of the level under it
    snapLevel: () => { if (kind !== 'roof') return null; const L = D.planCtx(T.host.live, T.level).view.levels; const i = L.findIndex((l) => l.id === T.level); return i > 0 ? L[i - 1].id : null; },
    from: () => (kind === 'roof' && t.stage === 1 ? null : null),
    cmdFor(ctx2, outline, dirDeg) {
      const O = [T.O[0], T.O[1]], d = t.dlg;
      if (kind === 'floor') return D.floorCmd({ outline }, { type: val(d, 'type'), O }, ctx2);
      if (kind === 'ceiling') return D.ceilingCmd({ outline }, { type: val(d, 'type'), heightIn: d.get('height')?.value, O }, ctx2);
      return D.roofCmd(outline, dirDeg ?? 90, { risePer12: d.get('rise')?.value, O }, ctx2);
    },
    outline() {
      if (byRoom) { const h = t.hit; return h?.ok ? h.outline : null; }
      const pts = t.stage === 1 || t.stage === 0 ? [...t.pts, ...(t.stage === 0 && t.cur ? [t.cur.p] : [])] : t.pts;
      return pts.length >= 3 ? pts : null;
    },
    paint(draw, c) {
      if (byRoom) { t.hit = D.roomHit(D.planCtx(T.host.live, T.level), c.raw, [T.O[0], T.O[1]]); if (t.hit.ok) lines(T, [...t.hit.outline, t.hit.outline[0]]); return; }
      if (t.stage === 1) {   // the roof's rise: an arrow from the middle toward the pointer, to the nearest axis
        const o = t.pts, cx = o.reduce((s, p) => s + p[0], 0) / o.length, cy = o.reduce((s, p) => s + p[1], 0) / o.length;
        lines(T, [...o, o[0]]);
        t.dir = axisDir([cx, cy], c.p);
        const r = Math.max(24, Math.sqrt(D.areaIn2(o)) / 4), a = (t.dir * Math.PI) / 180;
        lines(T, [[cx, cy], [cx + r * Math.cos(a), cy + r * Math.sin(a)]]);
        return;
      }
      for (const p of t.pts) dot(T, p);
      lines(T, [...t.pts, c.p, ...(t.pts.length > 1 ? [t.pts[0]] : [])]);
      dot(T, c.p);
    },
    build(ctx2) {
      if (byRoom) return t.hit?.ok ? t.cmdFor(ctx2, t.hit.outline) : null;
      if (t.stage === 1) return t.cmdFor(ctx2, t.pts, t.dir);
      const o = t.outline();
      if (!o) return null;
      return t.cmdFor(ctx2, o, 90);
    },
    async click(c) {
      if (byRoom) {
        const hit = D.roomHit(D.planCtx(T.host.live, T.level), c.raw, [T.O[0], T.O[1]]);
        if (!hit.ok) {
          toast(gapWords(T, c.raw) || 'The walls do not close this room: draw walls round it first', 'error', 5000);
          return;
        }
        await t.place(hit.outline);
        return;
      }
      if (t.stage === 1) { await t.place(t.pts, t.dir); return; }
      const p = c.p;
      if (t.pts.length >= 3 && Math.hypot(p[0] - t.pts[0][0], p[1] - t.pts[0][1]) < 3) { await t.finish(); return; }
      if (t.pts.length && Math.hypot(p[0] - t.pts[t.pts.length - 1][0], p[1] - t.pts[t.pts.length - 1][1]) < 1) { toast(SAY.tooShort, 'info', 2000); return; }
      t.pts.push(p);
      T.refreshTool();
    },
    async place(outline, dir) {
      let res;
      try { res = t.cmdFor(D.planCtx(T.host.live, T.level), outline, dir); } catch (e) { toast(e.message, 'error', 5000); return; }
      t.pts = []; t.stage = 0;
      await T.commit(res);
      T.draw.clear(); T.clearGhost(); T.refreshTool();
    },
    async finish() {
      if (byRoom) return;
      if (t.pts.length < 3) { toast(`Click at least three corners for the ${kind}`, 'info', 2500); return; }
      if (kind === 'roof' && t.stage === 0) { t.stage = 1; T.refreshTool(); return; }
      await t.place(t.pts, t.dir);
    },
    reset() { t.stage = 0; },
    hint(c) {
      if (byRoom) {
        const h = t.hit;
        if (!c) return `Click inside a room the walls close; Esc stops`;
        if (h?.ok) return `${kind === 'floor' ? 'Floor' : 'Ceiling'} for a ${sqFt(D.areaIn2(h.outline)).toLocaleString('en-US')} sq ft room — click puts it there; Esc stops`;
        return 'The walls do not close here: draw walls round the room first; Esc stops';
      }
      if (t.stage === 1) return `The roof rises toward ${Math.round(t.dir ?? 90)}° — click puts it that way; Esc goes back`;
      if (!t.pts.length) return lead(c, `Click the first corner of the ${kind}; Esc stops`);
      return lead(c, `Click the next corner; click the first corner or press Enter to close it${kind === 'roof' ? ', then point the way it rises' : ''}; Esc stops`);
    },
  };
  return t;
}

const axisDir = (from, to) => {
  const a = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
  return ((Math.round(a / 90) * 90) % 360 + 360) % 360;
};
