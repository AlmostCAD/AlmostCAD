// TAKEOFF's MODIFY tools (renderer UI): the takeoff's duct lines edited fitting by fitting, one fitting at a time
// (every edit a building model allows; neighbours stay connected; the edits are the
// takeoff that is sent). Picking: a click picks one fitting (a straight, an elbow, a transition or offset, a tap, a
// cap, a riser or drop, a box, a diffuser or grille, a runout and its flex); Tab, with the pointer over it, steps to its
// whole duct line and then to the line with everything hanging on it; Ctrl+click adds or takes away. The PROPERTIES
// panel shows what is picked and changes it (size, length, angle, elbow type, offset slope, heights, system); the
// tools: Move (the handle or typed distances), Copy, Delete, Split, Extend from an end, Add Branch, Heights.
//
// Every change is one undo step: the job is copied, changed (edit.js), JDcad's own heights are worked out again round
// it (tidyAuto + solveHeights: what was set by hand stays), and it goes back into the document.
import * as THREE from 'three';
import { h, toast, modal, iconEl, showMenu } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { TriadManip } from '../view/manipulators.js';
import { DrawLayer } from '../view/drawlayer.js';
import { legCue, legTint, paintLeg3d, LEG_TINT_PX } from '../view/legcue.js';
import { snapTo } from '../core/units.js';
import { shopPanel, section, infoRows, hint, button, fill, editRow, selectRow } from '../shop/panel.js';
import { fabChoices, fabTargets, lineFab, pieceFab, ownsFab, setFab } from './fab.js';
import { parseSize, sizeText, SYSTEMS, runSystemLabel, nameBySystem, WALLS, pieceWall, ROOF_TOPS, fanFlexAt, boxInlets, jobLiner, linerText, LINER_SIZES, segMetal } from './job.js';
import { orderKeys } from './engine.js';
import { acrossBend } from './offsets.js';
import { clearShift } from './clear.js';
import { solveHeights, heightRules } from './elevate.js';
import { openNet, verifyNet } from './fittingModel.js';
import {
  EXTENDS, refOf, sameRef, refItem, resize, move, setAngle, setLength, setElbowType, setOffsetAngle, setElevation, releaseHeights,
  splitAt, deletePieces, flexBack, setCollarMount, setDeviceWall, setTypeKind, setRiserSize, setTapFace, setVertOffset, addVertOffset, removeVertOffset, setRunout, disconnectPicked, pasteLines, addBranch, copyLines, tidyAuto, setFittingType, setFittingValue, addAccessory,
  rotate, disconnect, setEnd, setRiserTo, endKind, branchSize, tapToTee, teeToTap, setDropMount, addDeviceOnEnd, setUnit, unitKind, UNIT_KINDS,
  dropUnitsWithoutRisers, setRisingTo, setRisingSize, setRisingWay, setWall, renameLine, setAccessoryMark, setDevice, endOnUnit, setFitWall,
  setDropEnd, setRiserFoot, riserAloneOf, setAccessoryZ, setRiserTop, setRiserFloors, connect, setEndFlex, setBox, setLiner, setSpec, setLeftOut, setCornerRiser,
} from './edit.js';
import { connectorMethods, initConnectors } from './connectors.js';
import { dragMethods, draggable } from './drag.js';
import { placeMethods, END_WORDS, typedLength } from './place.js';
import { sheetToolMethods } from './sheettools.js';
import { pinnedMoved } from './sheetedit.js';
import { fittingChoices, pickedFitting, choiceLabel, defaultAccessory, accessoryLength, rolesOf } from './jductcam.js';
import { extraFields, accessoryKind, accessoryLabel, ACCESSORY_TYPES, BOUGHT, fittingSpec, shapeKey, END_TYPES, fittingLabelOf } from '../duct/jdfittings.js';
import { VOLUME_DAMPERS, RISING, risingSize } from './accessories.js';
import { hangerStation, rodText } from './hangers.js';
import { getHangerTables, hangerTablesWhy } from './hangertables.js';
import { wallDialog } from './ratedui.js';

// where the pointer last pressed (a list opened from the right-click ring shows there)
let lastPress = null;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', (e) => { lastPress = { x: e.clientX, y: e.clientY }; }, true);

// the accessories offered where Add Accessory clicks: every one AlmostCAM has for the duct's shape, and the bought ones
const accessoryChoices = (size) => (ACCESSORY_TYPES[shapeKey(size)] || []).filter((t) => fittingSpec(t) || BOUGHT[t]);
const ACC_ICON = { damper: 'duct-damper', door: 'duct-door', splitter: 'duct-splitter', fire: 'duct-fire', backdraft: 'duct-damper', motorized: 'duct-damper', attenuator: 'duct-splitter', coil: 'duct-coil' };
import { SCOPE_FIELDS, SCOPE_MAX, scopeOwners, commonScope, inheritedScope, scopeText, setScope, SERVICE_WORDS } from './scopes.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
// (round 9) a box's inlet with no duct on it: a duct to draw, or the drawing's existing main (nothing made for it)
const EXISTING_INLET = [['draw', 'To draw (no duct yet)'], ['existing', 'On existing duct']];
const LEN_STEP = 1 / 16;   // a drag lands on 1/16" (Shift: free), as Move/Copy's
const ANG_STEP = 15;       // a duct drawn from an end turns in 15 degree steps (Shift: free)
// how a fitting's own value reads: a count, an angle or a length (by its JDuctCAM label)
const COUNT_WORDS = /pieces|gores|blades|count|number|rows/i;
const ANGLE_WORDS = /angle|deg|slope|pitch|tilt|twist/i;
const WORD = {
  straight: 'Straight', elbow: 'Elbow', transition: 'Transition', offset: 'Offset', joint: 'Joint', cap: 'End cap',
  collar: 'Tap', riser: 'Riser', drop: 'Drop', end: 'Open end', line: 'Duct line', accessory: 'Accessory', tee: 'Tee',
};
/** An accessory's heading by what it is. */
const END_MENU = { cap: 'Make It a Cap', open: 'Make It an Open End', ended: 'Make It Open on Purpose', existing: 'Make It Meet Existing Duct', tapex: 'Make It Tap Existing Duct', sheet: 'Make It Run On to Another Sheet', louver: 'Make It End at a Louver', riser: 'Make It a Riser (Up)', alone: 'Make It a Riser Alone (Open Below)', drop: 'Make It a Drop (Down)' };
// what each scope tag is for (the row's tooltip), in the shop's words
const SCOPE_TIPS = {
  drawing: 'The sheet it was taken off (filled in from the sheet the takeoff was read from)',
  floor: 'The floor or level it goes on',
  system: 'The system it belongs to (blank: its air system goes to AlmostCAM)',
  change_order: 'The change order it belongs to (blank: the base contract)',
  user1: 'A word of your own to sort by',
  user2: 'Another word of your own to sort by',
};
const ACC_HEAD = { damper: 'DAMPER', door: 'ACCESS DOOR', splitter: 'SPLITTER', fire: 'FIRE DAMPER', backdraft: 'BACKDRAFT DAMPER', motorized: 'MOTORIZED DAMPER', attenuator: 'SOUND ATTENUATOR', coil: 'DUCT COIL / HEATER', coupling: 'COUPLING', other: 'ACCESSORY' };


/** The segment of a run nearest a plan point (its index). */
function nearSeg(r, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** A size typed into a Size row; a bare number on a round duct is its diameter (the row shows 12Ø). Throws the words for a bad one. */
export function typedSize(text, like = null) {
  let s = parseSize(text);
  if (!s && like?.shape === 'round' && /^\s*\d+(\.\d+)?\s*("|in)?\s*$/.test(String(text))) s = parseSize(`${parseFloat(text)}Ø`);
  if (!s) throw new Error(`"${text}" is not a size: write it as 16x12, 10Ø or 36x28 FO`);
  return s;
}

export class TakeoffModify {
  constructor(ws) {
    this.ws = ws;
    this.app = ws.app;
    this.vp = ws.vp;
    this.picks = [];           // [{ key, ref }]
    this.hover = null;         // { key, ref, hit }
    this.level = 0;            // Tab: 0 the fitting, 1 its line, 2 the line and all that hangs on it
    this.tool = null;
    this.props = shopPanel(this.app, { id: 'takeoff-props', title: 'PROPERTIES', key: 'takeoff-props', minW: 260, minH: 160, onClose: () => { this.propsClosed = true; } });
    this.drawing = new DrawLayer(this.vp, this.vp.groups.takeoff, { name: 'takeoff-draw' });
    this.draw = this.drawing.group;
    initConnectors(this);   // the duct ends', boxes' and air devices' connectors (connectors.js)
  }

  get job() { return this.ws.job; }

  // ================================================================== picking
  /** The model piece a reference is (in its item's model), its number there; -1 none. */
  pieceIndex(key, ref) {
    const m = this.ws.tm?.item(key);
    if (!m) return -1;
    return m.pieces.findIndex((p) => sameRef(refOf(p, key), ref));
  }
  pieceOf(ref) {
    if (!ref || ref.hanger) return null;
    const key = refItem(ref);
    const i = this.pieceIndex(key, ref);
    return i >= 0 ? this.ws.tm.item(key).pieces[i] : null;
  }

  /** What is under the pointer, as a pick at the Tab level: { key, refs: [{ key, ref }] } or null. */
  hitAt(x, y, opts = {}) {
    // (0.70.0) a tool run on a shop drawing's duct plan: what is under the pointer there (drawings/ducthost.js)
    if (this.onSheet) return this.onSheet.sheetHitAt(x, y, opts);
    const hit = this.ws.scene.pickAt(x, y, opts);
    if (!hit) return null;
    // (0.91.0) a hanger
    if (String(hit.key).startsWith('hanger:')) return { ...hit, ref: { hanger: hit.key.slice(7) } };
    const m = this.ws.tm.item(hit.key);
    const piece = hit.piece >= 0 ? m.pieces[hit.piece] : null;
    const ref = refOf(piece, hit.key, { base: hit.base });
    return { ...hit, ref };
  }
  /** A hit at a Tab level: the fitting, its whole line (or item), the line with what hangs on it. */
  levelPicks(hit, level = this.level) {
    // (0.91.0) a hanger is itself at every level
    if (String(hit.key).startsWith('hanger:')) return [{ key: hit.key, ref: { hanger: hit.key.slice(7) } }];
    const kind = hit.key.slice(0, hit.key.indexOf(':'));
    if (level === 0) return [{ key: hit.key, ref: hit.ref }];
    const whole = (key) => {
      const k = key.slice(0, key.indexOf(':')), id = key.slice(k.length + 1);
      return { key, ref: k === 'run' ? { run: id, kind: 'line' } : k === 'vav' ? { vav: id } : k === 'terminal' ? { terminal: id, part: 'device' } : { equipment: id } };
    };
    if (level === 1 || kind !== 'run') return [whole(hit.key)];
    // the line and everything that hangs on it, all the way down
    const job = this.job;
    const keys = new Set([hit.key]);
    const todo = [hit.key.slice(4)];
    while (todo.length) {
      const id = todo.pop();
      for (const r of job.runs) {
        if ([r.start, r.end].some((e) => e.k === 'tap' && e.on === id) && !keys.has(`run:${r.id}`)) { keys.add(`run:${r.id}`); todo.push(r.id); }
      }
      const me = job.runs.find((r) => r.id === id);
      if (me?.end.k === 'vav_in') {
        const v = job.vavs.find((x) => x.tag === me.end.tag);
        if (v) {
          keys.add(`vav:${v.tag}`);
          for (const r of job.runs) if (r.start.k === 'vav_out' && r.start.tag === v.tag && !keys.has(`run:${r.id}`)) { keys.add(`run:${r.id}`); todo.push(r.id); }
        }
      }
      for (const t of job.terminals) if (t.feed?.run === id) keys.add(`terminal:${t.tag}`);
      for (const c of job.collars) if (c.run === id) keys.add(`terminal:${c.grille}`);
    }
    return [...keys].filter((k) => this.ws.isBuilt(k)).map(whole);
  }

  /** The look of an item: { whole: 'sel' | 'hover' | null, spots: Map(piece -> 'sel' | 'hover') }. */
  look(key) {
    let whole = null;
    const spots = new Map();
    const mark = (list, how) => {
      for (const p of list) {
        if (p.key !== key) continue;
        const r = p.ref;
        if (r.kind === 'line' || r.vav || r.equipment || (r.terminal && r.part === 'device')) { if (whole !== 'sel') whole = how; continue; }
        if (r.terminal && r.part === 'flex') { spots.set('part:flex', how); continue; }
        if (r.terminal && r.part === 'runout') {
          const m = this.ws.tm.item(key);
          m.pieces.forEach((pc, i) => spots.set(i, how));
          continue;
        }
        const i = this.pieceIndex(key, r);
        if (i >= 0 && spots.get(i) !== 'sel') spots.set(i, how);
        // a rising branch lights with its riser
        if (r.kind === 'accessory') this.ws.tm.item(key)?.pieces.forEach((pc, j) => { if (pc.rising === r.acc && spots.get(j) !== 'sel') spots.set(j, how); });
      }
    };
    if (this.hover && !this.tool) mark(this.levelPicks(this.hover), 'hover');
    mark(this.picks, 'sel');
    return { whole, spots };
  }

  /** A pick that is still there: its item built, its fitting in its model. */
  valid(p) {
    const ws = this.ws;
    if (!ws.job || !ws.isBuilt(p.key)) return false;
    const r = p.ref;
    if (r.hanger || r.kind === 'line' || r.vav || r.terminal || r.equipment) return true;
    return this.pieceIndex(p.key, r) >= 0;
  }
  /** The piece a pick was, found again near where it was (same run and kind, within 2 ft); else as it was. */
  refind(p, at) {
    const r = p.ref;
    if (!r.run || r.kind === 'line' || !at) return p;
    const m = this.ws.tm?.item(p.key);
    if (!m) return null;
    let best = null, bd = 24;
    for (const pc of m.pieces) {
      const ref = refOf(pc, p.key);
      if (ref.kind !== r.kind) continue;
      const q = anchorOf(pc);
      const d = q ? Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]) : Infinity;
      if (d < bd) { bd = d; best = { key: p.key, ref }; }
    }
    return best;
  }
  /** After an undo / redo (or anything that changed the job): what is picked and no longer there lets go. */
  revalidate() {
    const was = this.picks.length;
    this.picks = this.picks.filter((p) => this.valid(p));
    if (this.picks.length !== was) this.ws.sel = this.picks[0]?.key || null;
    if (this.tool) this.endTool();
    this.renderProps();
    this.onSheet?.renderOverlay?.();
  }

  isPicked(p) { return this.picks.some((q) => q.key === p.key && sameRef(q.ref, p.ref)); }

  /** Pick these (replacing what was picked); the list and the browser follow the first. */
  setPicks(list, { fly = false } = {}) {
    this.picks = list.filter((p) => this.ws.isBuilt(p.key));
    if (this.picks.length) this.propsClosed = false;
    this.ws.sel = this.picks[0]?.key || null;
    this.ws.afterPick({ fly });
    this.renderProps();
    this.keepClear();
    this.onSheet?.renderOverlay?.();
  }

  /**
   * (round 136) What was just picked is never left under PROPERTIES or the TAKEOFF panel (they float over the drawing, as
   * BUILDING's do): the view slides the least that brings the piece's middle clear of them (clear.js).
   */
  keepClear() {
    if (!this.ws.active || this.onSheet || !this.picks.length) return;
    const vp = this.vp, c = vp?.dom?.getBoundingClientRect?.();
    if (!c || !c.width) return;
    const box = new THREE.Box3();
    for (const p of this.picks) { const b = this.ws.scene.itemBox(p.key); if (b && !b.isEmpty()) box.union(b); }
    if (box.isEmpty()) return;
    const pts = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(vp.toScreen([x, y, z]));
    const piece = { x0: Math.min(...pts.map((q) => q.x)), x1: Math.max(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), y1: Math.max(...pts.map((q) => q.y)) };
    const rects = [this.props?.el, this.ws.panel?.el, this.app.browser?.el].filter((el) => el && el.isConnected && el.style.display !== 'none' && el.getClientRects().length).map((el) => {
      const r = el.getBoundingClientRect();
      return { x0: r.left - c.left, y0: r.top - c.top, x1: r.right - c.left, y1: r.bottom - c.top };
    });
    const [dx, dy] = clearShift(piece, rects, { w: c.width, h: c.height });
    if (!dx && !dy) return;
    vp.nav.pan(dx, dy, vp.nav.target);
    vp.requestRender();
  }

  pointerMove(info) {
    this.lastXY = [info.x, info.y];
    if (this.tool) { this.tool.move?.(info); return true; }
    // a connector under the pointer (drag it to connect, click it to draw on from it) wins over the duct it is on
    if (this.connectorHover(info)) return true;
    const hit = this.hitAt(info.x, info.y);
    const was = this.hover;
    if (!hit) {
      if (was) { this.hover = null; this.level = 0; this.ws.refreshStates(); this.vp.dom.style.cursor = ''; this.app.updateHint(''); }
      return true;
    }
    // a new piece under the pointer starts again at the fitting
    if (!was || was.key !== hit.key || !sameRef(was.ref, hit.ref)) this.level = 0;
    this.hover = hit;
    this.ws.refreshStates();
    // a piece that drags shows the hand (drag.js): press and move to move it, a click picks it
    const lv = this.levelPicks(hit);
    this.hoverDrags = lv.length === 1 && draggable(this.job, lv[0].ref);
    this.vp.dom.style.cursor = this.hoverDrags ? 'grab' : 'pointer';
    this.hoverHint();
    return true;
  }
  hoverHint() {
    if (!this.hover || this.tool) return;
    if (this.hover.ref?.hanger) { this.app.updateHint('Click picks the hanger · Ctrl+click adds it · Delete deletes it · PROPERTIES > Along the line moves it'); return; }
    const run = this.hover.key.startsWith('run:');
    const drag = this.hoverDrags ? 'Drag moves it · ' : '';
    this.app.updateHint(drag + (run ? ['Click picks this fitting · Tab: the whole duct line', 'Click picks the duct line · Tab: with all that hangs on it', 'Click picks the line and all that hangs on it · Tab: back to the fitting'][this.level] : 'Click picks it · Ctrl+click adds it to what is picked'));
  }
  leave() {
    this.hoverConn = null;
    if (this.hover) { this.hover = null; this.level = 0; this.ws.refreshStates(); this.app.updateHint(''); } else this.drawConnectors();
  }
  /** A click (not a drag) on the canvas. */
  click(info) {
    if (this.tool) { this.tool.click?.(info); return; }
    const hit = this.hitAt(info.x, info.y);
    const add = info.e?.ctrlKey || info.e?.metaKey;
    if (!hit) { if (!add) this.setPicks([]); return; }
    const list = this.levelPicks(hit);
    // (0.91.0) hangers are picked with hangers only: Ctrl+click on one with duct picked starts again from it
    const hangerHit = !!list[0]?.ref?.hanger;
    if (add && this.picks.some((q) => !!q.ref?.hanger !== hangerHit)) { this.setPicks(list); return; }
    // (round 7) where it was clicked: Extend on a line of one straight goes from the end nearer it (it always went from
    // the line's end - a discharge read from its far cap was extended back over itself)
    this.pickAt = hit.point ? { key: hit.key, point: hit.point } : null;
    // the next pick starts at the fitting again (Tab is for one pick)
    this.level = 0;
    if (add) {
      // Ctrl+click: in when it is not picked, out when it is
      const allIn = list.every((p) => this.isPicked(p));
      const next = allIn ? this.picks.filter((q) => !list.some((p) => p.key === q.key && sameRef(p.ref, q.ref))) : [...this.picks, ...list.filter((p) => !this.isPicked(p))];
      this.setPicks(next);
    } else this.setPicks(list);
  }

  key(e) {
    const k = e.key;
    if (this.tool) {
      if (k === 'Escape') { this.endTool(); return true; }
      return !!this.tool.key?.(e);
    }
    if (k === 'Tab' && this.hover) {
      const max = this.hover.key.startsWith('run:') ? 3 : 2;
      this.level = (this.level + (e.shiftKey ? max - 1 : 1)) % max;
      this.ws.refreshStates();
      this.hoverHint();
      return true;
    }
    if (!this.picks.length) return false;
    if (k === 'Delete' || k === 'Backspace') { this.deletePicked(); return true; }
    // (0.91.0) a hanger moves along its duct: PROPERTIES > Along the line
    if (this.picks.some((p) => p.ref?.hanger) && /^[mrcdeMRCDE]$/.test(k)) { toast('A hanger moves along its duct: type where in PROPERTIES > Along the line', 'info', 3000); return true; }
    if (k === 'm' || k === 'M') { this.startMove(false); return true; }
    if (k === 'r' || k === 'R') { this.startMove(false, { turn: true }); return true; }
    if ((k === 'e' || k === 'E') && this.picks.length === 1) {
      const r = this.picks[0].ref;
      const run = r.run && this.job.runs.find((x) => x.id === r.run);
      if (run && r.which && EXTENDS.has(run[r.which].k)) { this.startExtend(run.id, r.which); return true; }
    }
    if ((k === 'f' || k === 'F') && this.picks.length === 1 && this.picks[0].ref.terminal) { this.startFlex(this.picks[0].ref.terminal); return true; }
    if (k === 'c' || k === 'C') { this.startMove(true); return true; }
    if (k === 'd' || k === 'D') { this.disconnectPickedNow(); return true; }
    return false;
  }

  // ================================================================== edits
  /**
   * One edit: fn(job) changes a copy (edit.js); JDcad's heights are worked out round it; one undo step. picks(res):
   * what is picked after (default: what was picked and is still there). -> the edit's result or null.
   */
  apply(label, fn, { picks = null, also = null } = {}) {
    const ws = this.ws;
    this.lastWhy = null;   // (what the net check refused, for whoever called: the automation reports it)
    this.lastRenamed = {}; // (the lines it renamed, { old: new }: the automation reports it)
    if (!ws.job) return null;
    // where each picked fitting is now: after the edit it is found again by where it is (an edit that adds points
    // before it renumbers its vertex)
    const anchors = this.picks.map((p) => ({ p, at: anchorOf(this.pieceOf(p.ref)) }));
    const job = clone(ws.job);
    const sysWas = new Map(ws.job.runs.map((r) => [r.id, r.sys]));
    const res = fn(job) || { ok: true, made: [] };
    if (res.ok === false) { toast(res.why || 'That cannot be done here', 'error', 4000); return null; }
    // a unit the takeoff put over risers that are gone goes with them
    dropUnitsWithoutRisers(job);
    // a line whose system the edit changed (or a line it made in another system) takes its system's name: SA-27 made
    // return is RA-27 (round 7) - what is picked, what was built and what the edit made follow it
    const renamed = new Map(nameBySystem(job, job.runs.filter((r) => sysWas.get(r.id) !== r.sys).map((r) => r.id)));
    const named = (id) => renamed.get(id) ?? id;
    this.lastRenamed = Object.fromEntries(renamed);
    if (renamed.size) {
      res.made = (res.made || []).map(named);
      const words = [...renamed].map(([a, b]) => `${a} is ${b} now`).join(', ');
      res.why = res.why ? `${res.why}. ${words}` : `${words} (${[...new Set([...renamed.values()].map((b) => SYSTEMS[job.runs.find((r) => r.id === b)?.sys]?.label).filter(Boolean))].join(', ')}'s name)`;
    }
    if (res.why) toast(res.why, 'info', 3500);
    // nothing changed (a cap put on a capped end): no undo step for it
    this.lastNoop = false;
    if (JSON.stringify(job) === JSON.stringify(ws.job)) { this.lastNoop = true; if (!res.why) toast(`${label}: it is that already`, 'info', 2500); return null; }
    tidyAuto(job);
    // (an edit the fitting net cannot read is refused out loud - round 7: a duct's end let go on a diffuser fed by flex
    // showed "let go to make it", then nothing happened and nothing was said)
    let checked;
    try {
      openNet(job);
      // every edit is checked: one that would join supply to return, tap a line onto itself or put a collar into a fitting is refused
      checked = verifyNet(ws.job, job);
    } catch (e) {
      this.lastWhy = `${label}: it could not be made (${e?.message || e})`;
      toast(this.lastWhy, 'error', 6000);
      console.error(e);
      return null;
    }
    if (!checked.ok) { this.lastWhy = checked.why; toast(checked.why, 'error', 5000); return null; }
    // (0.71.0) what is pinned stays where it is: an edit that would move, turn or take it out is refused
    const pins = pinnedMoved(ws.job, job, { rename: named });
    if (pins.length) {
      this.lastWhy = `${pins.slice(0, 3).join(', ')}${pins.length > 3 ? ` and ${pins.length - 3} more` : ''} ${pins.length === 1 ? 'is' : 'are'} pinned: unpin ${pins.length === 1 ? 'it' : 'them'} first (Unpin, UP)`;
      toast(this.lastWhy, 'error', 5000);
      return null;
    }
    const solved = solveHeights(job, { standards: ws.std }).job;
    // what was built stays built, and what the edit made with it
    const was = new Set(ws.order.slice(0, ws.shown));
    for (const [a, b] of renamed) if (was.has(`run:${a}`)) was.add(`run:${b}`);
    for (const id of res.made || []) was.add(`run:${id}`);
    // (a unit, an air device put in: built at once)
    for (const k of res.madeKeys || []) was.add(k);
    const order = orderKeys(solved);
    let count = 0;
    order.forEach((k, i) => { if (was.has(k)) count = i + 1; });
    // (also: what else changes with it in the same undo step - a shop drawing's label retyped, 0.69.0)
    ws.edit(label, (t, data) => { t.job = solved; t.count = count; also?.(data); });
    this.applying = true;
    try { ws.fromDoc(); } finally { this.applying = false; }
    const follow = (p) => (p?.ref?.run && renamed.has(p.ref.run) ? { ...p, key: p.key === `run:${p.ref.run}` ? `run:${named(p.ref.run)}` : p.key, ref: { ...p.ref, run: named(p.ref.run) } } : p);
    const next = picks ? (picks(res, solved) || []).map(follow) : anchors.map(({ p, at }) => this.refind(follow(p), at)).filter(Boolean);
    this.picks = (next || []).filter((p) => this.valid(p));
    ws.sel = this.picks[0]?.key || null;
    ws.afterPick();
    this.renderProps();
    // (0.69.0) made on a shop drawing's sheet: the sheet is drawn again
    this.onSheet?.ductEdited?.();
    return res;
  }

  /** A tap made a tee (Replace): the main is cut at the tap. */
  makeTee(run, which) {
    const job = this.ws.job;
    const on = job?.runs.find((r) => r.id === run)?.[which]?.on;
    return this.apply(`Tee for ${run}'s tap`, (job) => tapToTee(job, { run, which }), {
      picks: (res, solved) => {
        const main = solved.runs.find((r) => r.id === on);
        return main && main.end.k === 'tee' ? [{ key: `run:${on}`, ref: { run: on, kind: 'tee', which: 'end' } }] : [];
      },
    });
  }

  /** A tee made a tap: the ducts straight through it one line again. */
  makeTap(run, which) {
    return this.apply(`Tap for ${run}'s tee`, (job) => teeToTap(job, { run, which }), { picks: () => [] });
  }

  /** Delete what is picked. */
  deletePicked() {
    if (!this.picks.length) { toast('Pick what to delete first', 'info'); return; }
    // (0.91.0) hangers picked: they go - alone, or with the duct picked with them (a box on the sheet takes both)
    const hung = this.picks.filter((p) => p.ref?.hanger).map((p) => p.ref.hanger);
    const rest = this.picks.filter((p) => !p.ref?.hanger);
    if (hung.length && !rest.length) { this.deleteHangers(hung); return; }
    const refs = rest.map((p) => p.ref);
    const pieces = new Map(rest.map((p) => [p.ref, this.pieceOf(p.ref)]));
    const n = refs.length;
    this.apply(n === 1 && !hung.length ? `Delete ${this.nameOf(rest[0])}` : `Delete ${n + hung.length} pieces`, (job) => {
      const res = deletePieces(job, refs, (ref) => pieces.get(ref));
      if (hung.length && job.hangers) job.hangers.items = job.hangers.items.filter((h) => !hung.includes(h.id));
      return res;
    }, { picks: () => [] });
  }

  /** Disconnect what is picked from what it is connected to (edit.js disconnectPicked): nothing is deleted. */
  disconnectPickedNow() {
    if (!this.picks.length) { toast('Pick what to disconnect first', 'info'); return null; }
    const n = this.picks.length;
    return this.apply(n === 1 ? `Disconnect ${this.nameOf(this.picks[0])}` : `Disconnect ${n} pieces`, (job) => disconnectPicked(job, this.picks.map((p) => p.ref)));
  }

  /** Ctrl+C: the duct lines of what is picked (a fitting picked = its whole line) kept to paste (Ctrl+V). */
  copyPicked({ quiet = false } = {}) {
    const job = this.job;
    const ids = [...new Set(this.picks.map((p) => p.ref.run).filter(Boolean))];
    const runs = ids.map((id) => job.runs.find((r) => r.id === id)).filter(Boolean);
    if (!runs.length) { toast(this.picks.length ? 'Copy takes duct lines: pick a duct (air devices and boxes come from the takeoff)' : 'Pick the duct lines to copy first', 'info', 3500); return false; }
    const pts = runs.flatMap((r) => r.pts);
    const at = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
    const z = runs[0].segs[0]?.z ?? (job.heights?.ceiling ?? 108) + 18;
    // (kept on the app: it outlives this takeoff - paste into another design's takeoff)
    this.app.takeoffClip = { runs: JSON.parse(JSON.stringify(runs)), at, z };
    if (!quiet) toast(`Copied ${runs.length === 1 ? runs[0].id : `${runs.length} duct lines`}: Ctrl+V pastes ${runs.length === 1 ? 'it' : 'them'} where you point`, 'info', 2500);
    return true;
  }

  /** Ctrl+V: the copies follow the pointer on the plan; a click puts them there (Enter: where they are; Esc stops). */
  startPaste() {
    const clip = this.app.takeoffClip;
    if (!clip?.runs?.length) { toast('Nothing to paste: pick duct lines and press Ctrl+C first', 'info', 3000); return; }
    this.endTool();
    const ws = this.ws;
    const n = clip.runs.length;
    const tool = { kind: 'paste' };
    let d = null;
    const at = (x, y) => { const q = this.planAt(x, y, clip.z); return q ? [q[0] - clip.at[0], q[1] - clip.at[1], 0] : null; };
    const show = () => {
      if (!d) { ws.showJob(null); return; }
      // (a copy of the takeoff itself: of the last preview, the copies piled up as the pointer moved; not checked - the
      // copies come in unconnected)
      const j = clone(ws.previewing?.job || ws.job);
      const res = pasteLines(j, clip.runs, d);
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    const place = () => {
      if (!d) { toast('Point where the copies go', 'info'); return; }
      const dd = d;
      this.endTool();
      this.apply(n === 1 ? `Paste ${clip.runs[0].id}` : `Paste ${n} duct lines`, (job) => pasteLines(job, clip.runs, dd), {
        picks: (res) => res.made.map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })),
      });
    };
    tool.hintText = `Click where the ${n === 1 ? 'copy goes' : `${n} copies go`} (Enter puts ${n === 1 ? 'it' : 'them'} where ${n === 1 ? 'it is' : 'they are'}, Esc stops)`;
    tool.move = (info) => { d = at(info.x, info.y); show(); };
    tool.click = () => place();
    tool.key = (e) => { if (e.key === 'Enter') { place(); return true; } return false; };
    tool.end = () => ws.showJob(null);
    this.tool = tool;
    this.app.updateHint(tool.hintText);
    this.vp.dom.style.cursor = 'copy';
    // where the pointer is now (Ctrl+V with the pointer over the plan)
    if (this.lastXY) { d = at(...this.lastXY); show(); }
  }

  /** What a pick is called (the undo step, the panel's title). */
  nameOf(p) {
    const r = p.ref;
    // (0.91.0) a hanger: its number (H-4)
    if (r.hanger) return this.ws.hangerList?.find((x) => x.id === r.hanger)?.label || 'hanger';
    if (r.vav) return r.vav;
    if (r.terminal) return r.part === 'flex' ? `${r.terminal} flex` : r.part === 'runout' ? `${r.terminal} runout` : r.terminal;
    if (r.equipment) return r.equipment;
    return r.kind === 'line' ? r.run : `${r.run} ${(WORD[r.kind] || r.kind).toLowerCase()}`;
  }

  // ================================================================== the PROPERTIES panel
  renderProps() {
    const p = this.props;
    // (0.69.0) on a shop drawing's sheet too: DRAWING hosts the picks (drawings/ductsheet.js)
    if (!(this.ws.active || this.onSheet) || !this.ws.job || !this.picks.length || this.propsClosed) { p.hide(); return; }
    const body = [];
    if (this.picks.length === 1) body.push(...this.oneProps(this.picks[0]));
    else body.push(...this.manyProps());
    fill(p.body, ...body);
    if (!p.shown) p.show();
  }

  /** A row with a value box: label, text, on change: apply(text) -> true when it took (the shared one: shop/panel.js editRow). */
  row(label, text, on, { tip = '', placeholder = '' } = {}) {
    return editRow(label, text, on, { tip, placeholder });
  }
  /**
   * (round 137) A round run's vertical offsets (the ")(" the reader found): Offset rise (feet-inches, blank = the drawing gives
   * none: built at a placeholder of one duct diameter, to check) and Offset direction (Up / Down), one pair for each offset
   * (`near`: only those on that straight's piece).
   */
  vertRows(run, near = null) {
    const out = [];
    const list = (run.vert || []).map((v, i) => ({ v, i })).filter(({ v }) => !near || this.vertNear(v, near));
    const many = (run.vert || []).length > 1;
    for (const { v, i } of list) {
      const at = many ? ` ${i + 1}` : '';
      const size = run.segs[Math.min(run.segs.length - 1, Math.max(0, run.pts.findIndex((q) => Math.hypot(q[0] - v.at[0], q[1] - v.at[1]) < 1.5)))]?.size || run.segs[0].size;
      const was = Math.round(acrossBend(size));
      out.push(
        this.row(`Offset rise${at}`, v.rise != null ? this.fmtLen(v.rise) : '', (t) => {
          const blank = /^(none|-|—)?$/i.test(t.trim());
          const rise = blank ? null : this.len(t);
          return !!this.apply(blank ? `${run.id}'s offset rise: to check` : `${run.id}'s offset rise ${this.fmtLen(rise)}`, (j) => setVertOffset(j, run.id, { index: i, rise }), { picks: () => this.picks });
        }, { tip: `How far the duct steps at the ")(" the drawing shows, such as 1'-6" (blank: the drawing does not give it - built at ${this.fmtLen(was)}, one duct diameter, and listed to check)`, placeholder: `to check (${this.fmtLen(was)})` }),
        this.selectRow(`Offset direction${at}`, [['up', 'Up'], ['down', 'Down']], v.dir || 'down', (d) => !!this.apply(`${run.id}'s offset goes ${d}`, (j) => setVertOffset(j, run.id, { index: i, dir: d }), { picks: () => this.picks })),
        v.rise == null ? hint(`${run.id}'s offset: the drawing does not give the rise - to check. Type it in Offset rise.`) : null);
    }
    return out;
  }
  fmtLen(v) { return this.ws.fmt.short(v); }
  vertNear(v, piece) {
    if (!piece?.a || !piece?.b) return true;
    const dx = piece.b[0] - piece.a[0], dy = piece.b[1] - piece.a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((v.at[0] - piece.a[0]) * dx + (v.at[1] - piece.a[1]) * dy) / L2));
    return Math.hypot(piece.a[0] + t * dx - v.at[0], piece.a[1] + t * dy - v.at[1]) < 1.5 + 0;
  }
  vertButtons(run, piece, btns) {
    if (run.segs.some((s) => s.size?.shape === 'round')) btns.push(button('Add Vertical Offset', 'duct-offset', () => this.startPointTool('vert'), false, 'Put a vertical offset (the ")(") in this round duct where you click: its rise and direction are set in PROPERTIES'));
    const here = (run.vert || []).map((v, i) => ({ v, i })).filter(({ v }) => !piece || this.vertNear(v, piece));
    if (here.length) btns.push(button('Remove Vertical Offset', 'duct-straight', () => this.apply(`Remove ${run.id}'s vertical offset`, (j) => removeVertOffset(j, run.id, here[0].i), { picks: () => this.picks }), false, `Take ${here.length > 1 ? 'the first' : 'the'} vertical offset off ${run.id}: it runs level again`));
  }

  /**
   * A duct's wall (round 7: "SA-AL-DW" on a drawing - double wall, or lined): single wall, lined (1" liner) or double
   * wall, for one straight (seg) or the whole line (seg null: "Mixed" when its pieces differ).
   */
  wallRow(run, seg) {
    const segs = seg == null ? run.segs : [run.segs[seg]];
    const ws = [...new Set(segs.map((s) => s?.wall || ''))];
    const opts = [['', 'Single wall'], ['lined', 'Lined'], ['double', 'Double wall']];
    if (ws.length > 1) opts.unshift(['mixed', 'Mixed']);
    const who = seg == null ? run.id : `${run.id} straight`;
    return this.selectRow('Wall', opts, ws.length > 1 ? 'mixed' : ws[0], (v) => v !== 'mixed' && !!this.apply(`${v ? WALLS[v].label : 'Single wall'} ${who}`, (j) => setWall(j, [seg == null ? { run: run.id } : { run: run.id, seg }], v || null)));
  }

  /** (round 8) Duct lines left out of the takeoff (not this shop's work - a boiler's flue) or put back in it. */
  leaveOut(ids, out) {
    const n = ids.length;
    const label = out ? (n === 1 ? `Leave ${ids[0]} out of the takeoff` : `Leave ${n} lines out of the takeoff`) : (n === 1 ? `${ids[0]} back in the takeoff` : `${n} lines back in the takeoff`);
    return this.apply(label, (j) => setLeftOut(j, ids, out), { picks: () => this.picks });
  }

  /** (round 8) A duct line's Takeoff row: in it, or left out (kept and shown faded; not listed, not sent to AlmostCAM). */
  takeoffRow(runs) {
    const outs = [...new Set(runs.map((r) => !!r.leftOut))];
    const opts = [['in', 'In the takeoff'], ['out', 'Left out (not ours)']];
    if (outs.length > 1) opts.unshift(['mixed', 'Mixed']);
    return this.selectRow('Takeoff', opts, outs.length > 1 ? 'mixed' : outs[0] ? 'out' : 'in', (v) => v !== 'mixed' && !!this.leaveOut(runs.map((r) => r.id), v === 'out'));
  }

  /**
   * (round 8) The Wall row, and for lined duct its Liner - the job's (its spec, else the shop's standard) or one of its
   * own - and the sheet metal size it is made at when the drawings give clear inside sizes.
   */
  wallRows(run, seg) {
    const rows = [this.wallRow(run, seg)];
    const ks = (seg == null ? run.segs.map((_, k) => k) : [seg]).filter((k) => run.segs[k]?.wall === 'lined');
    if (!ks.length) return rows;
    const L = jobLiner(this.job, this.ws.std);
    const own = [...new Set(ks.map((k) => run.segs[k].liner || ''))];
    const opts = [['', `The job's (${linerText(L.t)})`], ...LINER_SIZES.map((t) => [String(t), linerText(t)])];
    if (own.length > 1) opts.unshift(['mixed', 'Mixed']);
    if (own.length === 1 && own[0] && !LINER_SIZES.includes(own[0])) opts.push([String(own[0]), linerText(own[0])]);
    const who = seg == null ? run.id : `${run.id} straight`;
    rows.push(this.selectRow('Liner', opts, own.length > 1 ? 'mixed' : String(own[0]), (v) => v !== 'mixed' && !!this.apply(v ? `${linerText(+v)} liner in ${who}` : `${who}'s liner: the job's`, (j) => setLiner(j, [seg == null ? { run: run.id } : { run: run.id, seg }], v ? +v : null))));
    if (L.clear) {
      const metal = [...new Set(ks.map((k) => sizeText(segMetal(this.job, run, k, this.ws.std).size)))];
      rows.push(infoRows([['Sheet metal', `${metal.join(', ')} (clear inside + liner)`]]));
    }
    return rows;
  }

  /**
   * A fitting's own wall (round 7): its ducts' (said which), or single wall, lined or double wall of its own - the 45
   * of a single wall main beside double wall duct.
   */
  fitWallRow(run, ref, piece) {
    const own = run.fit?.[ref.vtx]?.wall || '';
    const theirs = pieceWall({ runs: [{ ...run, fit: { ...(run.fit || {}), [ref.vtx]: { ...(run.fit?.[ref.vtx] || {}), wall: undefined } } }] }, piece);
    const word = (w) => (w ? WALLS[w].label : 'Single wall');
    const opts = [['', `Its duct's (${word(theirs).toLowerCase()})`], ['single', 'Single wall'], ['lined', 'Lined'], ['double', 'Double wall']];
    return this.selectRow('Wall', opts, own, (v) => !!this.apply(`${v ? (v === 'single' ? 'Single wall' : WALLS[v].label) : 'Its duct\'s wall'} ${this.nameOf({ ref })}`, (j) => setFitWall(j, ref, v || null), { picks: () => this.picks }));
  }

  /** A drop's Bottom (blank: just over the ceiling) and, with no air device on it, its Outlet (round 7). */
  dropRows(run, r, e) {
    const end = { run: run.id, which: r.which };
    const L = this.ws.fmt.long;
    const rows = [this.row('Bottom', Number.isFinite(e.bottom) ? L(e.bottom) : '', (t) => {
      const v = /^(none|-|—|ceiling)$/i.test(t.trim()) || !t.trim() ? null : this.len(t);
      return !!this.apply(v == null ? `${run.id}'s drop to the ceiling` : `${run.id}'s drop down to ${L(v)}`, (j) => setDropEnd(j, end, { bottom: v }), { picks: () => this.picks });
    }, { placeholder: this.job?.heights?.exposed && !e.grille ? 'the floor' : 'just over the ceiling', tip: `Where the drop ends, above the floor - a minus goes through the floor: -10" is the bottom of a 10" slab (blank: ${this.job?.heights?.exposed && !e.grille ? 'the floor - no ceiling' : 'just over the ceiling'})` })];
    if (!e.grille) {
      const shape = shapeKey(run.segs[r.which === 'start' ? 0 : run.segs.length - 1].size);
      const opts = [['', 'Open'], ...(END_TYPES[shape] || []).map((t) => [t, fittingLabelOf(t)])];
      rows.push(this.selectRow('Outlet', opts, e.jt?.type || '', (v) => !!this.apply(v ? `${run.id}'s drop: ${fittingLabelOf(v)}` : `${run.id}'s drop: open`, (j) => setDropEnd(j, end, { outlet: v }), { picks: () => this.picks })));
    }
    return rows;
  }

  /**
   * An air device's rows (round 7: one the schedule did not give - a big return grille - could not be given its
   * size or its air): its tag, its type on the schedule (or none), its CFM, its face and neck (typed: its own; "type"
   * puts its type's back), and what feeds it.
   */
  deviceRows(t, fedFrom) {
    const job = this.job, tag = t.tag;
    const T = t.type ? job.types?.[t.type] : null;
    const none = (s) => /^(none|-|—)$/i.test(s);
    const back = (s) => /^(type|none|-|—)$/i.test(s);
    const set = (label, vals) => !!this.apply(label, (j) => setDevice(j, tag, vals), { picks: (res) => [{ key: `terminal:${res.tag || tag}`, ref: { terminal: res.tag || tag, part: 'device' } }] });
    const types = Object.entries(job.types || {}).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
    const typeWord = (k, x) => [k, x.kind === 'grille' || x.service !== 'SA' ? `${SYSTEMS[x.service]?.label || ''} grille`.trim() : 'diffuser', x.face ? sizeText(x.face) : ''].filter(Boolean).join(' · ');
    const opts = [['', 'None (not on the schedule)'], ...types.map(([k, x]) => [k, typeWord(k, x)])];
    if (t.type && !types.some(([k]) => k === t.type)) opts.push([t.type, `${t.type} (not on the schedule)`]);
    const face = t.face || T?.face || null, neck = t.neck || T?.neck || null;
    return [
      this.row('Tag', tag, (s) => set(`Rename ${tag}`, { tag: s }), { tip: 'Its tag, such as R-3: typed, it is renamed' }),
      this.selectRow('Type', opts, t.type || '', (v) => set(v ? `${tag} type ${v}` : `${tag}: no type`, { type: v })),
      // (round 7) a supply type a diffuser or a grille - all of its devices (a lab's duct-mounted supply grilles were
      // read as diffusers, and a diffuser does not go on a duct)
      ...(T && (T.service || 'SA') === 'SA' ? [this.selectRow('Kind', [['diffuser', `Diffuser (every ${t.type})`], ['grille', `Grille or register (every ${t.type})`]], T.kind === 'grille' ? 'grille' : 'diffuser', (v) => !!this.apply(`${t.type}: ${v === 'grille' ? 'grilles or registers' : 'diffusers'}`, (j) => setTypeKind(j, t.type, v), { picks: () => this.picks }))] : []),
      this.row('CFM', t.cfm != null ? String(t.cfm) : '', (s) => {
        const v = none(s) ? null : Number(s.replace(/,/g, '').replace(/\s*cfm$/i, ''));
        if (v != null && !(v > 0)) throw new Error(`"${s}" is not a CFM, such as 450`);
        return set(`CFM of ${tag}`, { cfm: v });
      }, { tip: 'Its air from the plan, such as 450 (none takes it off)', placeholder: 'none' }),
      this.row('Face', face ? sizeText(face) : '', (s) => (back(s) ? set(`${tag}'s face: its type's`, { face: null }) : set(`Face of ${tag}`, { face: this.size(s) })), { tip: `Its face, such as 24x24${T?.face ? ` ("type" puts type ${t.type}'s ${sizeText(T.face)} back)` : ''}`, placeholder: 'its face size' }),
      this.row('Neck', neck ? sizeText(neck) : '', (s) => (back(s) ? set(`${tag}'s neck: its type's`, { neck: null }) : set(`Neck of ${tag}`, { neck: this.size(s) })), { tip: 'Its neck or collar, such as 12x12 or 10Ø', placeholder: 'its neck size' }),
      // (round 7) its hard runout (round duct from the spin-in, then the flex) and its volume damper - one fed by hand
      // had only flex, and no damper
      ...(t.feed && !t.feed.atEnd ? [
        this.row('Runout', this.ws.fmt.short(this.runoutLength(t)), (s) => {
          const v = /^(none|-|—|0|flex)$/i.test(s.trim()) ? 0 : this.len(s);
          return !!this.apply(v ? `${tag}'s runout ${this.ws.fmt.short(v)}` : `${tag}: flex off its spin-in`, (j) => setRunout(j, tag, v), { picks: () => this.picks });
        }, { tip: 'Its hard round runout from the spin-in straight out from its duct, such as 3\'-0"; the flex goes on from its end to the neck (0: flex straight off the spin-in)', placeholder: '0' }),
      ] : []),
      // (its damper also for a flex on a duct's end - round 7: CHECK said to take off the second damper of a runout line's
      // diffuser and there was no row for it)
      ...(t.feed ? [this.selectRow('Volume damper', [['yes', 'Yes'], ['no', 'No']], t.vd ? 'yes' : 'no', (v) => set(v === 'yes' ? `A volume damper for ${tag}` : `No volume damper for ${tag}`, { vd: v === 'yes' }))] : []),
      // (round 7) a grille in a wall opening, no duct: a relief or transfer grille, with a fire damper or without
      // (round 9) or a return or exhaust grille open to the ceiling plenum over it, no duct (a return through the ceiling)
      ...(t.kind === 'grille' ? [this.selectRow('Mounting', [['', 'Ducted (a duct, drop or flex)'], ['wall', 'In a wall, no duct'], ['wallfd', 'In a wall, with a fire damper'], ...(t.sys !== 'SA' ? [['plenum', 'Open to the plenum, no duct']] : [])], t.wall ? (t.fd ? 'wallfd' : 'wall') : t.plenum ? 'plenum' : '', (v) => !!this.apply(v === 'plenum' ? `${tag} open to the plenum` : v ? `${tag} in a wall${v === 'wallfd' ? ' with a fire damper' : ''}` : `${tag} ducted`, (j) => setDeviceWall(j, tag, v), { picks: () => this.picks }))] : []),
      // (round 7) a grille in a wall says its own system (return, exhaust or transfer): there is no duct to take it from
      ...(t.kind === 'grille' && t.wall ? [this.selectRow('System', [['RA', 'Return'], ['EA', 'Exhaust'], ['TA', 'Transfer']], t.sys, (v) => set(`${tag}: ${SYSTEMS[v]?.word || v}`, { sys: v }))] : []),
      infoRows([t.wall ? ['Fed from', 'In a wall'] : t.plenum ? ['Fed from', 'The plenum (no duct)'] : fedFrom]),
    ];
  }

  /** An air device's hard runout: from its duct's side (the spin-in) along its route to where the flex goes on. */
  runoutLength(t) {
    const path = t.feed?.path || [];
    if (!path.length) return 0;
    const r = this.job.runs.find((x) => x.id === t.feed.run);
    const seg = r ? r.segs[Math.max(0, Math.min(r.segs.length - 1, nearSeg(r, t.feed.tap)))] : null;
    let L = Math.hypot(path[0][0] - t.feed.tap[0], path[0][1] - t.feed.tap[1]) - (seg ? seg.size.w / 2 : 0);
    for (let i = 1; i < path.length; i++) L += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    return Math.max(0, L);
  }

  /**
   * A box's own rows (round 7): Tag, CFM, Inlet, Dual duct and a dual duct terminal's Hot deck inlet and the side it is
   * on (until a duct is on each deck: then they are where the ducts end); round 9: an inlet with no duct on it, to draw
   * or on existing duct.
   */
  boxRows(v) {
    const tag = v.tag;
    const ins = boxInlets(this.ws.job, tag);
    const set = (label, vals) => !!this.apply(label, (j) => setBox(j, tag, vals), { picks: (res) => [{ key: `vav:${res.tag || tag}`, ref: { vav: res.tag || tag } }] });
    const none = (x) => /^(none|-|—)$/i.test(x.trim());
    const dia = (x) => { const n = Number(String(x).trim().replace(/\s*(?:"|in\.?|Ø|dia\.?)+\s*$/i, '')); if (!(n > 0)) throw new Error(`"${x}" is not a round inlet, such as 10`); return n; };
    return [
      this.row('Tag', tag, (x) => set(`Rename ${tag}`, { tag: x }), { tip: 'Its tag, such as VAV-3: typed, it is renamed (its ducts keep it)' }),
      this.row('CFM', v.cfm != null ? String(v.cfm) : '', (x) => {
        const n = none(x) ? null : Number(x.replace(/,/g, '').replace(/\s*cfm$/i, ''));
        if (n != null && !(n > 0)) throw new Error(`"${x}" is not a CFM, such as 1200`);
        return set(`CFM of ${tag}`, { cfm: n });
      }, { tip: 'Its air from the schedule, such as 1200 (none takes it off)', placeholder: 'none' }),
      this.row(v.dual ? 'Cold deck inlet' : 'Inlet', v.inlet ? `${v.inlet}Ø` : '', (x) => set(`${tag}'s inlet`, { inlet: none(x) ? null : dia(x) }), { tip: 'Its round inlet, such as 10 (the schedule\'s inlet size)', placeholder: 'its inlet' }),
      this.selectRow('Dual duct', [['no', 'No (one inlet)'], ['yes', 'Yes (cold and hot deck)']], v.dual ? 'yes' : 'no', (x) => set(x === 'yes' ? `${tag} a dual duct terminal` : `${tag} one inlet`, { dual: x === 'yes' })),
      ...(v.dual ? [this.row('Hot deck inlet', v.inletHot ? `${v.inletHot}Ø` : '', (x) => set(`${tag}'s hot deck inlet`, { inletHot: none(x) ? null : dia(x) }), { tip: 'Its hot deck\'s round inlet, such as 8 (none: as the cold deck\'s)', placeholder: v.inlet ? `${v.inlet}Ø` : 'its inlet' })] : []),
      ...(v.dual && !(ins.cold && ins.hot) ? [this.selectRow('Hot deck side', [['right', 'Right of its cold deck'], ['left', 'Left of its cold deck']], v.hotSide === 'left' ? 'left' : 'right', (x) => set(`${tag}'s hot deck on the ${x}`, { hotSide: x }))] : []),
      // (round 9) an inlet with no duct on it: one to draw, or on an existing main (the drawing's - nothing to make)
      ...(!ins.cold ? [this.selectRow(v.dual ? 'Cold deck duct' : 'Inlet duct', EXISTING_INLET, v.inletExisting ? 'existing' : 'draw', (x) => set(x === 'existing' ? `${tag}'s ${v.dual ? 'cold deck ' : ''}inlet on existing duct` : `${tag}'s ${v.dual ? 'cold deck ' : ''}inlet duct to draw`, { inletExisting: x === 'existing' }))] : []),
      ...(v.dual && !ins.hot ? [this.selectRow('Hot deck duct', EXISTING_INLET, v.hotInletExisting ? 'existing' : 'draw', (x) => set(x === 'existing' ? `${tag}'s hot deck inlet on existing duct` : `${tag}'s hot deck inlet duct to draw`, { hotInletExisting: x === 'existing' }))] : []),
    ];
  }

  /** Several air devices' rows (round 7): what they share shown, "varies" where they differ; what is set goes on all. */
  manyDeviceRows(refs) {
    const job = this.job;
    const ts = refs.map((r) => job.terminals.find((t) => t.tag === r.terminal)).filter(Boolean);
    const tags = ts.map((t) => t.tag);
    const one = (f) => { const v = [...new Set(ts.map(f))]; return v.length === 1 ? v[0] : null; };
    const set = (label, vals) => !!this.apply(label, (j) => { for (const tag of tags) { const r = setDevice(j, tag, vals); if (r.ok === false) return r; } return { ok: true }; }, { picks: () => this.picks });
    const types = Object.entries(job.types || {}).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
    const type = one((t) => t.type || '');
    const opts = [...(type == null ? [['*varies', 'Varies']] : []), ['', 'None (not on the schedule)'], ...types.map(([k, x]) => [k, [k, x.kind === 'grille' || x.service !== 'SA' ? `${SYSTEMS[x.service]?.label || ''} grille`.trim() : 'diffuser', x.face ? sizeText(x.face) : ''].filter(Boolean).join(' · ')])];
    const size = (f) => { const v = one((t) => { const z = f(t); return z ? sizeText(z) : ''; }); return v ?? ''; };
    const faceOf = (t) => t.face || job.types?.[t.type]?.face || null, neckOf = (t) => t.neck || job.types?.[t.type]?.neck || null;
    const n = tags.length;
    const back = (x) => /^(type|none|-|—)$/i.test(x);
    return [
      this.selectRow('Type', opts, type ?? '*varies', (v) => v !== '*varies' && set(v ? `${n} air devices type ${v}` : `${n} air devices: no type`, { type: v })),
      this.row('CFM', one((t) => (t.cfm != null ? String(t.cfm) : '')) ?? '', (x) => {
        const v = /^(none|-|—)$/i.test(x) ? null : Number(x.replace(/,/g, '').replace(/\s*cfm$/i, ''));
        if (v != null && !(v > 0)) throw new Error(`"${x}" is not a CFM, such as 450`);
        return set(`CFM of ${n} air devices`, { cfm: v });
      }, { placeholder: one((t) => t.cfm) === null ? 'varies' : 'none', tip: 'One CFM for all of them (none takes it off)' }),
      this.row('Face', size(faceOf), (x) => (back(x) ? set(`${n} air devices' faces: their type's`, { face: null }) : set(`Face of ${n} air devices`, { face: this.size(x) })), { placeholder: 'varies', tip: 'One face size for all of them, such as 24x12 ("type": each its type\'s)' }),
      this.row('Neck', size(neckOf), (x) => (back(x) ? set(`${n} air devices' necks: their type's`, { neck: null }) : set(`Neck of ${n} air devices`, { neck: this.size(x) })), { placeholder: 'varies', tip: 'One neck size for all of them, such as 12x12 or 10Ø' }),
    ];
  }

  // a change that does not take (refused, with its toast) puts the box back as it was and the panel is drawn again
  selectRow(label, options, value, on) {
    return selectRow(label, options, value, on, { refused: () => this.renderProps() });
  }
  /**
   * A duct line's Start and End rows (round 7): what each end is - a cap, an open end, to existing duct, to another
   * sheet, a riser (with the unit it goes up to), a drop - picked here; an end on something (a tap, a tee, a unit, a box)
   * says what it is on.
   */
  lineEndRows(run, p) {
    const out = [];
    const on = { tap: (e) => `On ${e.on || 'a duct'} (a tap)`, tee: (e) => `Tee with ${(e.with || []).join(', ') || 'a duct'}`, unit: (e) => `On ${e.tag || 'a unit'}`, vav_in: (e) => `Into ${e.tag || 'a box'}${e.deck === 'hot' ? ' (its hot deck)' : this.job.vavs.find((v) => v.tag === e.tag)?.dual ? ' (its cold deck)' : ''}`, vav_out: (e) => `Out of ${e.tag || 'a box'}` };
    for (const w of ['start', 'end']) {
      const e = run[w];
      const label = w === 'start' ? 'Start' : 'End';
      const k = endKind(e);
      // (a drop to a grille: the other ends from here too - the grille lets go of it, as Disconnect does; round 7, a supply
      // main read as dropping to the grille at its riser could not be made a riser)
      if (k === 'drop' && e.grille) {
        const keep = { picks: () => [{ key: p.key, ref: { run: run.id, kind: 'line' } }] };
        out.push(this.selectRow(label, [[`grille:${e.grille}`, `Drops to ${e.grille}`], ...Object.entries(END_WORDS)], `grille:${e.grille}`, (v) => v.startsWith('grille:') || !!this.apply(`${END_WORDS[v]} on ${run.id}'s ${w}`, (j) => setEnd(j, { run: run.id, which: w }, v), keep)));
        continue;
      }
      // (a round end with an air device's flex straight on it: that is the end - no cap; the device's Disconnect or
      // Delete lets it go)
      const fx = k === 'cap' && (this.ws.job?.terminals || []).find((t) => t.feed?.run === run.id && t.feed.atEnd === w && t.feed.flex && !t.feed.noFlex);
      if (fx && (w === 'start' ? run.segs[0] : run.segs[run.segs.length - 1])?.size?.shape === 'round') { out.push(infoRows([[label, `Flex to ${fx.tag}`]])); continue; }
      const box = k === 'vav_in' || k === 'vav_out';
      if (!END_WORDS[k] && k !== 'unit' && !box) { out.push(infoRows([[label, on[k]?.(e) || k]])); continue; }
      // (round 7) or on a unit near it - a packaged unit beside the building has its ducts on its side, and a duct
      // could not be put on one by hand: the units within 30 ft of the end, nearest first
      const q = w === 'start' ? run.pts[0] : run.pts[run.pts.length - 1];
      const units = (this.job.equipment || []).filter((u) => u.xy).map((u) => [u, Math.hypot(u.xy[0] - q[0], u.xy[1] - q[1])]).filter(([, d]) => d <= 360).sort((a, b) => a[1] - b[1]).map(([u]) => [`unit:${u.tag}`, `On ${u.tag}`]);
      // (round 7) or into a VAV box near it, its inlet or its discharge - a box's duct read on the wrong side of it could
      // only be dragged there; supply only
      // (round 7: a dual duct terminal's cold and hot deck inlets)
      const boxes = run.sys !== 'SA' ? [] : (this.job.vavs || []).filter((v) => v.xy).map((v) => [v, Math.hypot(v.xy[0] - q[0], v.xy[1] - q[1])]).filter(([, d]) => d <= 360).sort((a, b) => a[1] - b[1])
        .flatMap(([v]) => [...(v.dual ? [[`vav:${v.tag}:in`, `Into ${v.tag} (its cold deck)`], [`vav:${v.tag}:hot`, `Into ${v.tag} (its hot deck)`]] : [[`vav:${v.tag}:in`, `Into ${v.tag} (its inlet)`]]), [`vav:${v.tag}:out`, `Out of ${v.tag} (its discharge)`]]);
      const cur = k === 'unit' ? `unit:${e.tag}` : box ? `vav:${e.tag}:${k === 'vav_in' ? (e.deck === 'hot' ? 'hot' : 'in') : 'out'}` : k;
      if (k === 'unit' && !units.some(([v]) => v === cur)) units.unshift([cur, `On ${e.tag}`]);
      if (box && !boxes.some(([v]) => v === cur)) boxes.unshift([cur, on[k](e)]);
      // (round 7) or dropping to an air device right by it (within 3 ft) - a diffuser on the duct's very end: its neck under
      // the end could not be dragged to (no move on the screen), and it was fed by a spin-in in a cap (a diffuser
      // on its duct's end is a drop)
      const out3 = new Set(['RA', 'EA', 'TA']);
      const devs = (this.job.terminals || []).filter((t) => t.xy && (t.sys === run.sys || (t.kind === 'grille' && out3.has(t.sys) && out3.has(run.sys))) && Math.hypot(t.xy[0] - q[0], t.xy[1] - q[1]) <= 36)
        .sort((a, b) => Math.hypot(a.xy[0] - q[0], a.xy[1] - q[1]) - Math.hypot(b.xy[0] - q[0], b.xy[1] - q[1])).map((t) => [`dev:${t.tag}`, `Drops to ${t.tag}`]);
      const keep = { picks: () => [{ key: p.key, ref: { run: run.id, kind: 'line' } }] };
      out.push(this.selectRow(label, [...Object.entries(END_WORDS), ...units, ...boxes, ...devs], cur, (v) => (v.startsWith('unit:')
        ? !!this.apply(`${run.id}'s ${w} on ${v.slice(5)}`, (j) => endOnUnit(j, { run: run.id, which: w }, v.slice(5)), keep)
        : v.startsWith('vav:')
          ? !!this.apply(`${run.id}'s ${w} ${v.endsWith(':out') ? 'out of' : 'into'} ${v.split(':')[1]}${v.endsWith(':hot') ? '\'s hot deck' : ''}`, (j) => connect(j, { run: run.id, which: w }, { vav: v.split(':')[1], side: v.split(':')[2] }), keep)
          : v.startsWith('dev:')
            ? !!this.apply(`${run.id}'s ${w} drops to ${v.slice(4)}`, (j) => connect(j, { run: run.id, which: w }, { terminal: v.slice(4) }), keep)
            : !!this.apply(`${END_WORDS[v]} on ${run.id}'s ${w}`, (j) => setEnd(j, { run: run.id, which: w }, v), keep))));
      // (round 7) on a fan or an air handler: its flex connector there (the specs' flexible connections at fans) - the
      // Takeoff Standards' makes one at every such end; No takes this one off
      if (k === 'unit' && fanFlexAt(this.job, { ...e, fc: true }) && (w === 'start' ? run.segs[0] : run.segs[run.segs.length - 1])?.size?.shape !== 'round') {
        const std = this.ws.std?.fanFlex?.value !== false;
        const has = fanFlexAt(this.job, e, std);
        // ("Flex connector"; a line on a fan at both ends says which - the longer label did not fit the panel)
        const both = ['start', 'end'].every((x) => run[x].k === 'unit' && fanFlexAt(this.job, { ...run[x], fc: true }));
        out.push(this.selectRow(both ? `Flex conn. ${w}` : 'Flex connector', [['yes', `Yes, at ${e.tag}`], ['no', 'No']], has ? 'yes' : 'no', (v) => !!this.apply(v === 'yes' ? `A flex connector at ${e.tag}` : `No flex connector at ${e.tag}`, (j) => setEndFlex(j, { run: run.id, which: w }, v === 'yes', std), keep)));
      }
      if (k === 'riser' || k === 'alone') {
        const none = (t) => /^(none|-|—)$/i.test(t);
        out.push(this.row(`${label} goes up to`, e.tag || '', (t) => !!this.apply(none(t) ? `${run.id}'s riser: no unit` : `${run.id} up to ${t.toUpperCase()}`, (j) => setRiserTo(j, { run: run.id, which: w }, none(t) ? '' : t)), { tip: 'The unit it goes up to, such as RTU-1: the takeoff puts that unit on the roof over its risers, with its CFM from the schedule (none: no unit)', placeholder: 'RTU-1' }));
        // (round 7) how many levels it climbs: a first floor's riser up through the floor above to the roof (a dryer duct
        // "through second floor plenum, and up through the roof") stopped at the floor above
        if (!e.tag) {
          const rise = [['1', 'The level above'], ['2', 'Two levels up (through the floor above)'], ['3', 'Three levels up'], ['4', 'Four levels up']];
          out.push(this.selectRow(`${label} rises to`, rise, String(e.floors || 1), (v) => !!this.apply(v === '1' ? `${run.id} up to the level above` : `${run.id} up ${v} levels`, (j) => setRiserFloors(j, { run: run.id, which: w }, Number(v)), keep)));
        }
        // ("Termination" - "Start termination" / "End termination" on a line rising at both ends)
        out.push(...this.roofTopRows(run, w, keep, run.start.k === 'riser' && run.end.k === 'riser' ? `${label} ` : ''));
      }
    }
    return out;
  }

  /**
   * A riser's top through the roof (round 7: "terminate 24" above roof with bird and insect screen and 45 deg elbow
   * pointing down"; a dryer's roof vent): Termination, and with one, how far above the roof and its bird screen. None
   * for a riser going up to a unit (the unit is its top).
   */
  roofTopRows(run, which, keep = { picks: () => this.picks }, prefix = '') {
    const e = run[which];
    if (e?.k !== 'riser' || e.tag) return [];
    const L = this.ws.fmt.short;
    const ref = { run: run.id, which };
    const rf = e.roof || null;
    // ("Termination", the shop's word: "Top" was the duct's top height on the same panel - round 7)
    const rows = [this.selectRow(prefix ? `${prefix}termination` : 'Termination', [['', 'None (stops at the roof)'], ...Object.entries(ROOF_TOPS).map(([k, t]) => [k, t.word])], rf?.top || '', (v) => !!this.apply(v ? `${run.id}: ${ROOF_TOPS[v].word.toLowerCase()} on top` : `${run.id} up to the roof`, (j) => setRiserTop(j, ref, v), keep))];
    if (rf && ROOF_TOPS[rf.top]?.above) {
      rows.push(this.row('Above the roof', L(rf.above), (t) => {
        const v = this.len(t);
        return v != null && !!this.apply(`${run.id} ${L(v)} above the roof`, (j) => setRiserTop(j, ref, rf.top, { above: v }), keep);
      }, { tip: 'How far its top stands above the roof - the drawings\' usual "minimum 24 inches above roof"' }));
    }
    if (rf && (ROOF_TOPS[rf.top]?.elbows.length || rf.top === 'open')) {
      rows.push(this.selectRow('Bird screen', [['yes', 'Yes'], ['no', 'No']], rf.screen ? 'yes' : 'no', (v) => !!this.apply(`${run.id}: ${v === 'yes' ? 'a bird screen' : 'no bird screen'}`, (j) => setRiserTop(j, ref, rf.top, { screen: v === 'yes' }), keep)));
    }
    return rows;
  }

  /**
   * A duct line's one System (job.js settleRunSystem): the air systems to pick from, or the shop's own words (what
   * AlmostCAM gets as the system; the air system stays as it was). Several lines: the system they share, "varies".
   */
  systemRow(runs) {
    const words = [...new Set(runs.map(runSystemLabel))];
    const text = words.length === 1 ? words[0] : '';
    const ids = runs.map((r) => r.id);
    // (the air systems, the boiler's services and the own systems the takeoff's lines already have - round 8)
    const own = [...new Set(this.job.runs.map((r) => scopeText(r.scope?.system)).filter(Boolean))];
    const options = [...new Set([...Object.values(SYSTEMS).map((v) => v.label), ...SERVICE_WORDS, ...own])];
    // Enter takes it at once (a pick from the list's popup keeps the focus in the box); leaving the box too
    return editRow('System', text, (t) => {
      const who = runs.length === 1 ? runs[0].id : `${runs.length} lines`;
      return !!this.apply(`System of ${who}`, (j) => { const r = setScope(j, ids.map((id) => ({ run: id, kind: 'line' })), 'system', t); return r.ok ? { ok: true } : { ok: false, why: r.reason }; });
    }, { tip: 'Supply, Return, Exhaust, Outside air or Transfer - or the shop\'s own name for the system (what AlmostCAM gets)', placeholder: words.length > 1 ? 'varies' : '', maxlength: SCOPE_MAX, norm: scopeText, allowEmpty: true, enterCommits: true, datalist: { id: 'tk-systems', options } });
  }
  len(text) {
    let v = NaN;
    try { v = this.app.doc.evalExpr(text, 'length'); } catch (e) { throw new Error(`"${text}" is not a length (${e.message})`); }
    if (!Number.isFinite(v)) throw new Error(`"${text}" is not a length`);
    return v;
  }
  ang(text) {
    let v = NaN;
    try { v = this.app.doc.evalExpr(/[a-z°]/i.test(text) ? text : `${text} deg`, 'angle'); } catch (e) { throw new Error(`"${text}" is not an angle (${e.message})`); }
    if (!Number.isFinite(v)) throw new Error(`"${text}" is not an angle`);
    return v;
  }
  size(text, like = null) { return typedSize(text, like); }

  /** The height rows (bottom and top above the floor) for these references at the duct's band. */
  heightRows(refs, band) {
    const L = this.ws.fmt.long;
    const set = (at) => (t) => !!this.apply(`Height of ${refs.length === 1 ? this.nameOf({ ref: refs[0] }) : `${refs.length} pieces`}`, (job) => setElevation(job, refs.map((r) => (r.vav ? { ...r, casingH: band?.casingH } : r)), this.len(t), { at, std: this.ws.std }));
    return [
      this.row('Bottom', band ? L(band.bottom) : '', set('bottom'), { tip: 'Bottom of the duct above the floor', placeholder: band ? '' : 'varies' }),
      this.row('Top', band ? L(band.top) : '', set('top'), { tip: 'Top of the duct above the floor', placeholder: band ? '' : 'varies' }),
    ];
  }

  /**
   * The JDuctCAM fitting the piece is made as (Type, the fittings that can stand there) and, for one JDCAD does not
   * draw itself, its own values (what its JDuctCAM tile starts with: a radius, a door's size...).
   */
  typeRows(ref, piece, label = 'Type') {
    const ch = piece ? fittingChoices(this.job, piece, this.ws.std) : null;
    if (!ch || ch.options.length < 2) return [];
    const opts = ch.options.map((o) => [o.type, o.label]);
    if (!opts.some(([v]) => v === ch.current)) opts.unshift([ch.current, choiceLabel(ch.current)]);
    const rows = [this.selectRow(label, opts, ch.current, (v) => this.changeType(ref, piece, ch, v))];
    const pick = pickedFitting(this.job, piece);
    if (pick && pick.type === ch.current) rows.push(...this.valueRows(ref, pick, rolesOf(piece, pick.type, this.job, this.ws.std)));
    return rows;
  }
  /** A fitting made another type (PROPERTIES' Type, the sheet's Change Type): ch = fittingChoices of its piece. */
  changeType(ref, piece, ch, v) {
    const o = ch.options.find((x) => x.type === v);
    // (round 8, L12) a jog made one piece, or two elbows again: what is picked after is its offset, or its first elbow
    const run = ref.run ? this.job.runs.find((x) => x.id === ref.run) : null;
    const k = v === 'jog_one' ? piece.jogAt : ref.vtx;
    const one = run && v === 'jog_one' && Number.isInteger(k) ? sizeText(run.segs[k - 1].size) === sizeText(run.segs[k].size) : false;
    const picks = run && v === 'jog_one' && Number.isInteger(k) ? () => [{ key: `run:${run.id}`, ref: { run: run.id, kind: one ? 'offset' : 'transition', vtx: k } }]
      : run && v === 'two_elbows' && piece?.jog ? () => [{ key: `run:${run.id}`, ref: { run: run.id, kind: 'elbow', vtx: ref.vtx } }] : null;
    return !!this.apply(`${choiceLabel(v)} at ${this.nameOf({ ref })}`, (j) => setFittingType(j, ref, v, { base: o?.base || null }), picks ? { picks } : undefined);
  }

  valueRows(ref, pick, roles = null) {
    const L = this.ws.fmt.long;
    return extraFields(pick.type, roles).map((f) => {
      const cur = pick.params?.[f.key] ?? f.value;
      if (f.kind === 'text') {
        return this.row(f.label, String(cur), (t) => !!this.apply(`${f.label} of ${this.nameOf({ ref })}`, (j) => setFittingValue(j, ref, f.key, t === String(f.value) ? null : t)), { tip: 'As AlmostCAM writes it (its tile\'s choices)' });
      }
      const kind = COUNT_WORDS.test(f.label) ? 'count' : ANGLE_WORDS.test(f.label) ? 'angle' : 'length';
      const shown = kind === 'length' ? L(cur) : kind === 'angle' ? `${Math.round(cur * 10) / 10}°` : String(cur);
      return this.row(f.label, shown, (t) => {
        let v;
        if (kind === 'count') { v = Number(t); if (!Number.isInteger(v) || v < 0) throw new Error(`"${t}" is not a whole number`); }
        else v = kind === 'angle' ? this.ang(t) : this.len(t);
        return !!this.apply(`${f.label} of ${this.nameOf({ ref })}`, (j) => setFittingValue(j, ref, f.key, v === f.value ? null : v));
      }, { tip: kind === 'length' ? 'A length (AlmostCAM\'s tile starts it here)' : kind === 'angle' ? 'Degrees' : 'How many' });
    });
  }

  oneProps(p) {
    if (p.ref?.hanger) return this.hangerProps(p.ref.hanger);
    const ws = this.ws, job = this.job, r = p.ref;
    const L = ws.fmt.long, S = ws.fmt.short;
    const out = [];
    const btns = [];
    const moveBtn = button('Move', 'move-translate', () => this.startMove(false), false, 'Move it: drag the arrows or type how far (M)');
    const delBtn = button('Delete', 'delete', () => this.deletePicked(), r.kind === 'joint', r.kind === 'joint' ? 'A joint goes with the straight it is on' : 'Delete it (Delete)');
    const turnBtn = button('Rotate', 'move-rotate', () => this.startMove(false, { turn: true }), false, r.kind === 'elbow' ? 'Turn the duct after it round the elbow: drag the turn dot or type the angle (R)' : r.kind === 'collar' ? 'Swing the branch round where it taps (R)' : 'Turn it in plan: drag the turn dot or type the angle (R)');
    if (r.vav) {
      const v = job.vavs.find((x) => x.tag === r.vav);
      const part = ws.tm.item(p.key).parts.find((x) => x.kind === 'vav');
      // (round 7: its tag, air and inlet were only said, and a dual duct terminal - a cold and a hot deck inlet - had no
      // place: set here)
      out.push(section(v?.dual ? 'DUAL DUCT TERMINAL' : 'VAV BOX', ...(v ? this.boxRows(v) : []), infoRows([['Heights', v?.fixedZ ? 'set by hand' : 'AlmostCAD sets them']]),
        ...(part ? this.heightRows([r], { bottom: part.z - part.casing.h / 2, top: part.z + part.casing.h / 2, casingH: part.casing.h }) : [])));
      btns.push(moveBtn, turnBtn);
      if (job.runs.some((x) => (x.end.k === 'vav_in' && x.end.tag === r.vav) || (x.start.k === 'vav_out' && x.start.tag === r.vav))) btns.push(button('Disconnect', 'unlink', () => this.disconnectPickedNow(), false, `Let ${r.vav}'s ducts go of it: their ends are left open where they are (D)`));
      btns.push(delBtn);
    } else if (r.terminal) {
      const t = job.terminals.find((x) => x.tag === r.terminal);
      const what = r.part === 'flex' ? 'FLEX' : r.part === 'runout' ? 'RUNOUT' : t?.kind === 'grille' ? 'GRILLE' : 'DIFFUSER';
      const spin = r.part === 'runout' ? ws.tm.item(p.key)?.pieces.find((x) => x.kind === 'collar' && x.spinIn) : null;
      const fedFrom = ['Fed from', t?.feed?.run || job.collars.find((c) => c.grille === t?.tag)?.run || job.runs.find((x) => ['start', 'end'].some((w) => x[w].k === 'drop' && x[w].grille === t?.tag))?.id || ''];
      out.push(section(what, ...(r.part === 'device' && t ? this.deviceRows(t, fedFrom) : [infoRows([['Tag', t?.tag], ['Type', t?.type], ['Air', t?.cfm ? `${t.cfm} cfm` : ''], ['Neck', t?.neck ? sizeText(t.neck) : ''], fedFrom, r.part === 'runout' && t?.vd ? ['Damper', 'volume damper past the tap'] : null])]),
        ...(spin ? this.typeRows(r, spin, 'Tap fitting') : [])));
      if (r.part === 'device') btns.push(moveBtn, button('Rotate', 'move-rotate', () => this.startMove(false, { turn: true }), false, `Turn ${r.terminal} where it is: its face and neck turn (R)`), button('Flex', 'duct-flex', () => this.startFlex(r.terminal), false, `Flex to ${r.terminal}: click the duct it comes off (F)`));
      // a duct's end drops to it: on the duct's very end (a sidewall grille or register) or down in the ceiling
      const dropEnd = r.part === 'device' && t ? job.runs.flatMap((x) => ['start', 'end'].map((w) => x[w])).find((e) => e.k === 'drop' && e.grille === t.tag) : null;
      if (dropEnd) {
        const onEnd = dropEnd.mount === 'end';
        btns.push(button(onEnd ? 'Drop to Ceiling' : 'On Duct End', onEnd ? 'duct-offset' : 'duct-cap', () => this.apply(onEnd ? `${t.tag} in the ceiling` : `${t.tag} on the duct's end`, (j) => setDropMount(j, t.tag, onEnd ? 'ceiling' : 'end'), { picks: () => this.picks }), false, onEnd ? `${t.tag} down in the ceiling, the duct turning down to it` : `${t.tag} on the duct's very end, standing up (a sidewall grille or register)`));
      }
      // (round 7) a register or grille already in: on a duct itself (its collar) - only a new one could go on one
      if (r.part === 'device' && t && !t.wall) btns.push(button('Put on Duct', 'duct-tap', () => this.startOnDuct(t.tag), false, `Put ${t.tag} on a duct: click the duct - it goes on the duct itself there, no runout or flex${t.kind !== 'grille' && t.sys === 'SA' ? ' (a diffuser: under it)' : ''}`));
      // on its duct's collar: in the ceiling under the duct, or standing on the duct's side (a sidewall grille off a
      // corridor main - round 7)
      const col = r.part === 'device' && t ? job.collars.find((c) => c.grille === t.tag) : null;
      if (col && col.mount !== 'side' && !(t.sys === 'SA' && t.kind !== 'grille')) btns.push(button('On Duct Side', 'duct-cap', () => this.apply(`${t.tag} on ${col.run}'s side`, (j) => setCollarMount(j, t.tag, 'side'), { picks: () => this.picks }), false, `${t.tag} standing on ${col.run}'s side, facing out (a sidewall grille or register on its collar) - on the side it is drawn`));
      if (col?.mount === 'side') {
        btns.push(button('Other Side', 'move-rotate', () => this.apply(`${t.tag} to ${col.run}'s other side`, (j) => setCollarMount(j, t.tag, 'flip'), { picks: () => this.picks }), false, `${t.tag} on the other side of ${col.run}, facing the other way`));
        btns.push(button('Under the Duct', 'duct-offset', () => this.apply(`${t.tag} under ${col.run}`, (j) => setCollarMount(j, t.tag, 'ceiling'), { picks: () => this.picks }), false, `${t.tag} in the ceiling right under ${col.run}, its neck up into it`));
      }
      if (r.part === 'device' && t?.feed?.noFlex) btns.push(button('Flex Back', 'duct-flex', () => this.apply(`Flex back on ${t.tag}`, (j) => flexBack(j, t.tag), { picks: () => this.picks }), false, `Put ${t.tag}'s flex back on its runout`));
      if (r.part === 'device' && t?.feed && (t.feed.path || []).length) btns.push(button('Take Runout Off', 'delete', () => this.apply(`Take ${t.tag}'s runout off`, (j) => deletePieces(j, [{ terminal: t.tag, part: 'runout' }]), { picks: () => this.picks }), false, `Take ${t.tag}'s runout and flex off the branch (it is left unfed)`));
      if (r.part === 'device' && t?.feed && !t.feed.noFlex) btns.push(button('Disconnect', 'unlink', () => this.disconnectPickedNow(), false, `Take ${t.tag}'s flex off: its runout stays, open at its end (D)`));
      // (round 7) on a duct's collar, or a duct's end dropping to it: let go too - a grille on a collar showed no way off it
      // but Delete
      else if (r.part === 'device' && t && (col || dropEnd)) btns.push(button('Disconnect', 'unlink', () => this.disconnectPickedNow(), false, col ? `Take ${t.tag} off ${col.run}: it stays where the drawing has it, fed by nothing (D)` : `Let the duct's end go of ${t.tag}: the end is left open (D)`));
      btns.push(button('Delete', 'delete', () => this.deletePicked(), false, r.part === 'device' ? 'Delete it, with its runout and flex' : r.part === 'flex' ? 'Take the flex off (the runout stays, open at its end)' : 'Take the runout and its flex off (the device is left unfed)'));
    } else if (r.equipment) {
      const e = job.equipment.find((x) => x.tag === r.equipment);
      if (!e) return [hint('That unit is not in the takeoff any more.')];
      const k = unitKind(e.type);
      const on = job.runs.filter((x) => ['start', 'end'].some((w) => x[w].k === 'unit' && x[w].tag === e.tag)).map((x) => x.id);
      // a unit put in by hand, or one with its size, is a box in the ceiling: its kind, size and CFM change here (round 7)
      // (round 7: a rooftop unit drawn beside its ducts, nothing rising to it, stands on a pad where it is drawn - its
      // size is the drawn box's, and changes here too)
      const box = !!(e.byHand || e.size) && (k !== 'RTU' || !(e.risers && e.risers.length));
      // (round 7) its size is typed for every unit - one over its risers or under its tee downs too (an air handler, on
      // the schedule the reading missed, stood as the standards' box); shown as it is built
      const built = ws.tm?.item(p.key)?.parts?.find((x) => (x.kind === 'unit' || x.kind === 'rtu') && x.size);
      const sz = (e.kept || e.byHand) && e.size ? e.size : built?.size || e.size || UNIT_KINDS[k].size;
      out.push(section('UNIT', infoRows([['Tag', e.tag], ['Ducts on it', on.join(', ') || '—']]),
        this.selectRow('Kind', Object.entries(UNIT_KINDS).map(([key, v]) => [key, `${v.word} (${key})`]), k, (v) => !!this.apply(`Kind of ${e.tag}`, (j) => setUnit(j, e.tag, { type: v }), { picks: () => this.picks })),
        this.row('Size', `${sz.l}x${sz.w}x${sz.h}`, (t) => {
          const m = /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)$/i.exec(t.replace(/"/g, '').trim());
          if (!m) throw new Error(`"${t}" is not a size: length x width x height, 48x24x12`);
          return !!this.apply(`Size of ${e.tag}`, (j) => setUnit(j, e.tag, { size: { l: +m[1], w: +m[2], h: +m[3] } }), { picks: () => this.picks });
        }, { tip: 'Length x width x height in inches (the schedule\'s dimensions)' }),
        this.row('CFM', e.cfm != null ? String(e.cfm) : '', (t) => {
          const v = t.trim() ? Number(t) : null;
          if (t.trim() && !(Number.isFinite(v) && v > 0)) throw new Error(`"${t}" is not a CFM`);
          return !!this.apply(`CFM of ${e.tag}`, (j) => setUnit(j, e.tag, { cfm: v }), { picks: () => this.picks });
        }, { placeholder: 'none', tip: 'Its air, from the schedule' })));
      btns.push(moveBtn, button('Rotate', 'move-rotate', () => this.startMove(false, { turn: true }), false, `Turn ${e.tag} in plan where it is: the duct ends on it go round with it (R)`), button('Duct', 'duct-run', () => { const c = this.connectorList().find((x) => x.kind === 'unit' && x.unit === e.tag && x.free); if (c) this.startDuct({ fromUnit: { tag: e.tag, at: c.at, dir: c.dir } }); else toast(`Both ends of ${e.tag} have a duct on them`, 'info', 2500); }, !box || k === 'RTU' || k === 'ACCU' || !!e.risers?.length, k === 'RTU' ? `Draw duct with Duct; its Start or End in PROPERTIES puts it on ${e.tag}` : k === 'ACCU' ? `A condensing unit has no duct: its refrigerant lines run to its air handler` : e.risers?.length ? `${e.tag} stands over its risers or under its drops: its ducts come off them` : `Draw duct from a free end of ${e.tag}`),
        button('Delete', 'delete', () => this.deletePicked(), false, `Delete ${e.tag}: the ducts on it are left open`));
    } else {
      const run = job.runs.find((x) => x.id === r.run);
      if (!run) return [hint('That duct is not in the takeoff any more.')];
      const piece = this.pieceOf(r);
      // (its line's System: the shop's own name for it when it has one - round 8, a boiler's flue)
      const sys = runSystemLabel(run) || run.sys;
      const heights = run.fixedZ ? 'set by hand' : 'AlmostCAD sets them';
      // (round 8: a lined duct's bottom and top are its sheet metal's when its clear size grows)
      const band = (seg) => { const s = run.segs[seg]; const d = s ? segMetal(this.job, run, seg, this.ws.std).size.d : 0; return s && s.z != null ? { bottom: s.z - d / 2, top: s.z + d / 2 } : null; };
      const sizeRow = (label, size, refs, opts = {}) => this.row(label, sizeText(size), (t) => !!this.apply(`Size of ${this.nameOf(p)}`, (j) => { const s = this.size(t, size); for (const x of refs) { const res = resize(j, x, s, opts); if (!res.ok) return res; } return { ok: true }; }), { tip: 'Type a size: 16x12, 10Ø, 36x28 FO (the transitions beside it come on their own)' });
      if (r.kind === 'line') {
        const sizes = [...new Set(run.segs.map((s) => sizeText(s.size)))];
        const zs = [...new Set(run.segs.map((s) => s.z))];
        let total = 0;
        for (let i = 1; i < run.pts.length; i++) total += Math.hypot(run.pts[i][0] - run.pts[i - 1][0], run.pts[i][1] - run.pts[i - 1][1]);
        // (a riser alone: the line is the riser - its length up from its foot, its pieces and accessories all of it)
        const alonePieces = riserAloneOf(run) ? (this.ws.tm?.item(p.key)?.pieces || []).filter((q) => q.alone && q.a && q.b) : [];
        const alone = alonePieces.length ? alonePieces : null;
        const footEnd = alone ? run[riserAloneOf(run) === 'start' ? 'end' : 'start'] : null;
        if (alone) total = Math.max(...alone.flatMap((q) => [q.a[2], q.b[2]])) - Math.min(...alone.flatMap((q) => [q.a[2], q.b[2]]));
        out.push(section('DUCT LINE',
          // (round 7) its name, typed: a line cut in two was SA-1b, SA-1bb, and could not be given its name back
          this.row('Line', run.id, (t) => !!this.apply(`Rename ${run.id}`, (j) => renameLine(j, run.id, t), { picks: (res) => (res.made?.[0] ? [{ key: `run:${res.made[0]}`, ref: { run: res.made[0], kind: 'line' } }] : this.picks) }), { tip: 'The line\'s name, such as SA-1: typed, it is renamed (what is on it goes with it)' }),
          infoRows([[alone ? 'Length (up)' : 'Length', L(total)], ['Heights', alone ? (Number.isFinite(footEnd?.bottom) ? 'From its foot up' : footEnd?.k === 'unit' ? `From ${footEnd.tag}'s top up` : 'From the ceiling up') : heights]]),
          // (round 7) where a riser alone stands open: an exhaust fan's duct down from the roof, open 9" below the ceiling
          ...(alone ? [this.row('Bottom', Number.isFinite(footEnd?.bottom) ? L(footEnd.bottom) : '', (t) => {
            const v = /^(none|-|—|ceiling)$/i.test(t.trim()) || !t.trim() ? null : this.len(t);
            return !!this.apply(v == null ? `${run.id}'s foot in the ceiling` : `${run.id}'s foot at ${L(v)}`, (j) => setRiserFoot(j, run.id, v), { picks: () => this.picks });
          }, { placeholder: 'just in the ceiling', tip: 'Where the riser stands open, above the floor - such as 9" under the ceiling (blank: just in the ceiling)' })] : []),
          sizes.length === 1 ? sizeRow('Size', run.segs[0].size, [r]) : this.row('Size', '', (t) => !!this.apply(`Size of ${run.id}`, (j) => resize(j, r, this.size(t, run.segs[0].size))), { placeholder: sizes.join(' → '), tip: 'One size for the whole line' }),
          this.systemRow([run]),
          this.takeoffRow([run]),
          ...this.wallRows(run, null),
          ...this.vertRows(run),
          // (round 7) its two ends, set here: the end cap is a thin piece to click, and its connector's ring draws duct on
          ...this.lineEndRows(run, p),
          ...(alone ? [] : this.heightRows([r], zs.length === 1 && sizes.length === 1 ? band(0) : null))));
        this.vertButtons(run, null, btns);
        btns.push(moveBtn, turnBtn, button('Copy', 'copy', () => this.copyPicked(), false, 'Copy the line to paste it (Ctrl+C): Paste puts it where you point'), button('Copy and Move', 'copy', () => this.startMove(true), false, 'Copy the line and move the copy: drag the arrows or type how far (C)'));
        const tied = ['start', 'end'].filter((w) => !EXTENDS.has(run[w].k) && run[w].k !== 'riser' && run[w].k !== 'tee' && !(run[w].k === 'drop' && !run[w].grille));
        if (tied.length) btns.push(button('Disconnect', 'unlink', () => this.disconnectPickedNow(), false, `Let ${run.id} go at ${tied.length === 2 ? 'both ends' : `its ${tied[0]}`}: left open where it is, nothing deleted (D)`));
        if (run.fixedZ) btns.push(button('AlmostCAD Sets Heights', 'duct-offset', () => this.apply(`Heights of ${run.id} by AlmostCAD`, (j) => releaseHeights(j, [run.id])), false, 'Hand its heights back: AlmostCAD runs it under the structure and drops it under bigger lines it crosses'));
        // (round 7) a branch tapped on its main: made a tee from here too - its tap's collar is a few inches to click
        const tapEnd = ['start', 'end'].find((w) => run[w].k === 'tap');
        if (tapEnd) btns.push(button('Make It a Tee', 'duct-tee', () => this.makeTee(run.id, tapEnd), false, `${run[tapEnd].on || 'The main'} is cut where ${run.id} taps on and a tee put in (the part after it a line of its own)`));
        btns.push(delBtn);
      } else if (r.kind === 'straight') {
        const cur = piece ? Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1]) : 0;
        out.push(section('STRAIGHT', infoRows([['Line', run.id], ['System', sys], ['Heights', heights]]),
          sizeRow('Size', run.segs[r.seg].size, [r]),
          ...this.wallRows(run, r.seg),
          ...this.vertRows(run, piece),
          this.row('Length', L(cur), (t) => {
            const want = this.len(t);
            const res = this.apply(`Length of ${this.nameOf(p)}`, (j) => setLength(j, r, want, { current: cur }));
            const now = this.picks[0] && this.pieceOf(this.picks[0].ref);
            // a straight under a bigger duct is as long as the crossing needs (JDcad's own offsets at each end)
            if (res && now && Math.abs(Math.hypot(now.b[0] - now.a[0], now.b[1] - now.a[1]) - want) > 1) toast('That straight runs under a crossing duct: its offsets stay where the crossing needs them, and the duct after it moved along', 'info', 5000);
            return !!res;
          }, { tip: 'Between the fittings at its ends; the duct after it moves along' }),
          ...this.heightRows([r], band(r.seg))));
        btns.push(moveBtn, turnBtn,
          button('Add Fitting', 'duct-tee', () => this.startAddFitting('branch'), false, 'A tap, tee or Y, a transition, an offset or a damper on this straight: click where it goes'),
          button('Split', 'break', () => this.startPointTool('split'), false, 'Split it where you click (a point to change size or height at)'),
          button('Add Branch', 'duct-tap', () => this.startPointTool('branch'), false, 'Tap a new branch on it where you click, then click where it runs'),
          button('Add Accessory', 'duct-damper', () => this.startPointTool('accessory'), false, 'Put a damper, an access door or a splitter in it where you click (its Type changes it)'));
        this.vertButtons(run, piece, btns);
        // Extend from the end of the line this straight is at, when that end is capped or open (round 7: a line of one
        // straight, the end nearer where it was picked)
        const ends = [r.seg === 0 ? 'start' : null, r.seg === run.segs.length - 1 ? 'end' : null].filter((w) => w && EXTENDS.has(run[w].k));
        const nearer = ends.length > 1 ? this.endNearPick(p, run) : null;
        if (ends.length) btns.push(button('Extend', 'extend', () => this.startExtend(run.id, nearer || (ends.includes('end') ? 'end' : 'start')), false, ends.length > 1 ? 'Draw more duct from the end nearer where you picked it' : 'Draw more duct from this end'));
        // an open end of the line at this straight: cap it
        const open = ends.find((w) => run[w].k === 'open');
        if (open) btns.push(button('Cap End', 'duct-cap', () => this.capEnd(run.id, open), false, `Put an end cap on ${run.id}'s open end`));
        // (round 7, a renovation: the new duct joins the existing duct here - no cap, no open end)
        const meets = ends.find((w) => !run[w].existing);
        if (meets) btns.push(button('Meets Existing', 'duct-straight', () => this.apply(`${run.id} meets existing duct`, (j) => setEnd(j, { run: run.id, which: meets }, 'existing'), { picks: () => this.picks }), false, `${run.id}'s ${meets === 'end' ? 'end' : 'start'} joins the existing duct there: no cap to make, no open end`));
        // (round 7, a partial plan: the duct runs on past the plan's edge, onto another sheet - nothing made at this end)
        const onward = ends.find((w) => !run[w].sheet);
        if (onward) btns.push(button('Other Sheet', 'duct-straight', () => this.apply(`${run.id} runs on to another sheet`, (j) => setEnd(j, { run: run.id, which: onward }, 'sheet'), { picks: () => this.picks }), false, `${run.id}'s ${onward === 'end' ? 'end' : 'start'} runs on past the plan's edge, onto another sheet: no cap to make, no open end`));
        // a grille, register or diffuser on the end of the line (open or capped)
        if (ends.length) {
          const gw = ends.includes('end') ? 'end' : 'start';
          btns.push(button('Grille on End', 'tk-grille', (e) => this.deviceOnEnd(run.id, gw, e?.currentTarget?.getBoundingClientRect?.()), false, `Put a grille, register or diffuser on ${run.id}'s ${gw === 'end' ? 'end' : 'start'}: pick its type from the schedule`));
        }
        btns.push(delBtn);
      } else if (r.kind === 'elbow') {
        // (round 8, L13: a riser on a corner - its turn in plan, and how far it goes up or down)
        const ang = piece ? ((piece.planAngle ?? piece.angle) * 180) / Math.PI : 90;
        const corner = piece?.cornerRiser != null;
        const dzC = corner ? (run.segs[r.vtx]?.z ?? 0) - (run.segs[r.vtx - 1]?.z ?? 0) : 0;
        out.push(section(corner ? 'RISER ON A CORNER' : 'ELBOW', infoRows([['Line', run.id], ['System', sys], ['Heights', heights], corner ? [dzC >= 0 ? 'Up' : 'Down', S(Math.abs(dzC)), 'From the leg before it to the leg after it: an elbow off the run into the riser, an elbow out of it'] : null]),
          sizeRow('Size', run.segs[r.vtx - 1].size, [r]),
          this.row('Angle', `${Math.round(ang * 10) / 10}°`, (t) => !!this.apply(`Angle of ${this.nameOf(p)}`, (j) => setAngle(j, r, this.ang(t))), { tip: 'Its turn in plan; the duct after it swings round' }),
          corner || piece?.riserCan ? this.selectRow('Height change', [['riser', 'A riser on the corner (two elbows)'], ['offset', 'An offset after the turn']], corner ? 'riser' : 'offset', (v) => !!this.apply(v === 'riser' ? `A riser on ${run.id}'s corner` : `An offset after ${run.id}'s turn`, (j) => setCornerRiser(j, r, v === 'riser'))) : null,
          ...(run.segs[r.vtx - 1].size.shape === 'rect' ? this.typeRows(r, piece) : [this.selectRow('Type', [['radius', 'Radius'], ['mitered', 'Mitered (square throat)']], piece?.mitered ? 'mitered' : 'radius', (v) => this.apply(`${v === 'mitered' ? 'Mitered' : 'Radius'} elbow ${run.id}`, (j) => setElbowType(j, r, v)))]),
          piece && Number.isInteger(r.vtx) ? this.fitWallRow(run, r, piece) : null,
          ...this.heightRows([r], band(r.vtx))));
        btns.push(moveBtn, turnBtn, delBtn);
      } else if (r.kind === 'transition' || r.kind === 'offset') {
        const rise = piece ? piece.b[2] - piece.a[2] : 0;
        const k = r.vtx;
        // (round 7) a transition's slope too: its sides off the duct's axis - the standards' converging or diverging
        // angle until one is set (a short transition said "a steeper transition" and could not be made one)
        const resizes = piece && piece.sizeA && piece.sizeB && sizeText(piece.sizeA) !== sizeText(piece.sizeB);
        const bigger = resizes && piece.sizeB.w * piece.sizeB.d >= piece.sizeA.w * piece.sizeA.d;
        const slope = run.fit?.[k]?.offsetDeg ?? (resizes ? (bigger ? ws.std.transitionDeg?.diverging ?? 20 : ws.std.transitionDeg?.converging ?? 30) : ws.std.offsetDeg?.value ?? 45);
        // (round 8, L12: a jog made one piece - how far over its outlet is, to the left or right of the way its line runs)
        const jg = piece?.jog;
        out.push(section(r.kind === 'offset' ? 'OFFSET' : 'TRANSITION', infoRows([['Line', run.id], ['System', sys], ['Length', piece ? S(piece.length) : ''], jg ? ['Over', `${S(Math.abs(jg.off))} to the ${jg.off >= 0 ? 'left' : 'right'}`, 'How far its outlet is over from its inlet, looking along the line'] : null, [rise >= 0 ? 'Rise' : 'Drop', Math.abs(rise) > 0.25 ? S(Math.abs(rise)) : '']]),
          r.kind === 'offset' ? sizeRow('Size', run.segs[k].size, [{ ...r, kind: 'elbow', vtx: k }]) : sizeRow('Size before', run.segs[k - 1].size, [r], { side: 'a' }),
          r.kind === 'offset' ? null : sizeRow('Size after', run.segs[k].size, [r], { side: 'b' }),
          (Math.abs(rise) > 0.25 || resizes) && !jg ? this.row('Slope', `${Math.round(slope * 10) / 10}°`, (t) => !!this.apply(`Slope of ${this.nameOf(p)}`, (j) => setOffsetAngle(j, r, this.ang(t))), { tip: resizes ? 'Its sides off the duct\'s axis: steeper is shorter (Takeoff Standards sets the usual)' : 'Off the duct\'s axis (45° is as long as it rises)' }) : null,
          ...this.typeRows(r, piece),
          piece && Number.isInteger(k) ? this.fitWallRow(run, r, piece) : null,
          ...this.heightRows([r], band(k))));
        btns.push(button('Move', 'move-translate', () => this.startMove(false), false, 'Slide it along the duct (M)'), delBtn);
      } else if (r.kind === 'accessory') {
        const ac = run.acc?.[r.acc];
        // (a smoke or combination damper is headed as what it is, not "fire damper")
        const at = piece?.type || ac?.type;
        const rising = RISING.has(at);
        const down = rising && !!ac?.down;
        const what = rising ? (down ? 'TEE DOWN (DROP)' : 'TEE UP (RISER)') : at === 'smoke_damper' ? 'SMOKE DAMPER' : at === 'fire_smoke_damper' ? 'FIRE / SMOKE DAMPER' : at === 'flex_section' ? 'FLEX CONNECTOR' : ACC_HEAD[accessoryKind(at)] || 'ACCESSORY';
        const seg = piece?.seg ?? 0;
        const room = piece ? Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1], piece.b[2] - piece.a[2]) : 0;
        const rs = rising ? risingSize(ac) : null;
        const none = (t) => /^(none|-|—)$/i.test(t);
        out.push(section(what, infoRows([['Line', run.id], ['System', sys], ['Size', sizeText(piece?.size || run.segs[seg].size)], piece?.short ? ['Room', S(room), 'The straight it sits in is shorter than it: it is cut at its own length, check where it goes'] : null]),
          // (round 7) its mark on the drawing (MD-4): its own row in the takeoff list, with it in AlmostCAM's notes
          rising ? null : this.row('Mark', ac?.mark || '', (t) => { const off = /^(none|-|—)$/i.test(t); return !!this.apply(off ? `${run.id}'s accessory: no mark` : `Mark ${t.toUpperCase()}`, (j) => setAccessoryMark(j, r, off ? '' : t)); }, { tip: 'Its mark on the drawing, such as MD-4: the takeoff list counts it on a row of its own (none takes it off)', placeholder: 'MD-4' }),
          // (round 7) a tee up's riser: its size and the unit it goes up to (that unit stands on the roof over it); a tee
          // down's drop: the unit under it (that unit stands on the floor under its drops - an air handler)
          rising ? this.selectRow('Branch', [['up', 'Up (riser)'], ['down', 'Down (drop)']], down ? 'down' : 'up', (v) => !!this.apply(v === 'down' ? `${run.id}'s tee down` : `${run.id}'s tee up`, (j) => setRisingWay(j, r, v === 'down'), { picks: () => this.picks })) : null,
          rising ? this.row(down ? 'Drop size' : 'Riser size', sizeText(rs), (t) => { const z = parseSize(t); return !!z && !!this.apply(`${run.id}'s ${down ? 'drop' : 'riser'} ${sizeText(z)}`, (j) => setRisingSize(j, r, z)); }, { tip: down ? 'Across the duct x along it, such as 14x14, or round, such as 6Ø (a collar in the duct\'s bottom): the drop goes down from the duct\'s bottom to the unit under it' : 'Across the duct x along it, such as 12x24, or round, such as 8Ø: the riser rises from the duct\'s top to the roof' }) : null,
          rising ? this.row(down ? 'Goes down to' : 'Goes up to', ac?.to || '', (t) => !!this.apply(none(t) ? `${run.id}'s ${down ? 'drop' : 'riser'}: no unit` : `${run.id}'s ${down ? 'drop down' : 'riser up'} to ${t.toUpperCase()}`, (j) => setRisingTo(j, r, none(t) ? '' : t)), { tip: down ? 'The unit under it, such as AHU-3: the takeoff stands that unit on the floor under its drops, with its CFM from the schedule (none: no unit)' : 'The unit it goes up to, such as RTU-1: the takeoff puts that unit on the roof over its risers, with its CFM from the schedule (none: no unit)', placeholder: down ? 'AHU-3' : 'RTU-1' }) : null,
          ...this.typeRows(r, piece),
          this.row('Length', L(ac?.len ?? accessoryLength(piece?.type || ac?.type || '', ws.std)), (t) => !!this.apply(`Length of ${this.nameOf(p)}`, (j) => setFittingValue(j, r, 'len', this.len(t))), { tip: 'Along the duct; the straight round it is cut to suit' }),
          // (round 7) in a riser alone: where on the riser - its middle's height (a damper "in the ductwork below the
          // ceiling")
          ...(piece?.alone ? [this.row('Middle at', L(Number.isFinite(ac?.z) ? ac.z : (piece.a[2] + piece.b[2]) / 2), (t) => {
            const v = /^(none|-|—|foot)$/i.test(t.trim()) ? null : this.len(t);
            return !!this.apply(v == null ? `${this.nameOf(p)} at the foot` : `${this.nameOf(p)} at ${L(v)}`, (j) => setAccessoryZ(j, r, v), { picks: () => this.picks });
          }, { tip: 'Its middle\'s height above the floor, on the riser (foot: just over the riser\'s foot)' })] : this.heightRows([{ run: run.id, kind: 'straight', seg }], band(seg)))));
        if (!piece?.alone) btns.push(button('Move', 'move-translate', () => this.startMove(false), false, 'Slide it along the duct (M)'));
        btns.push(delBtn);
      } else if (r.kind === 'tee') {
        const seg = r.which === 'end' ? run.segs.length - 1 : 0;
        const names = run[r.which]?.with || [];
        out.push(section(names.length > 2 ? 'CROSS' : 'TEE', infoRows([['Line', run.id], ['System', sys], ['Size', sizeText(run.segs[seg].size)], ['Ducts on it', names.join(', ') || '—']])));
        btns.push(button('Make It a Tap', 'duct-tap', () => this.makeTap(run.id, r.which), false, 'The duct that runs straight through it becomes one line again, the branch a tap on it'), delBtn);
      } else {
        // ends: a cap, a tap, a riser, a drop, a joint
        const seg = r.which === 'end' ? run.segs.length - 1 : r.which === 'start' ? 0 : r.seg ?? 0;
        const e = r.which ? run[r.which] : null;
        out.push(section((WORD[r.kind] || 'Piece').toUpperCase(), infoRows([['Line', run.id], ['System', sys], r.kind === 'collar' ? null : ['Size', sizeText(run.segs[seg].size)], r.kind === 'collar' ? ['Tapped on', e?.on] : null, r.kind === 'drop' ? ['Down to', e?.grille] : null]),
          // (round 7) the unit a riser goes up to, typed: the takeoff puts it on the roof over its risers with its CFM
          r.kind === 'riser' && r.which ? this.row('Goes up to', e?.tag || '', (t) => !!this.apply(/^(none|-|—)$/i.test(t) ? `${run.id}'s riser: no unit` : `${run.id} up to ${t.toUpperCase()}`, (j) => setRiserTo(j, { run: run.id, which: r.which }, /^(none|-|—)$/i.test(t) ? '' : t)), { tip: 'The unit it goes up to, such as RTU-1: the takeoff puts that unit on the roof over its risers, with its CFM from the schedule (none: no unit)', placeholder: e?.note && !/^up$/i.test(e.note) && !e.tag ? e.note.slice(0, 40) : 'RTU-1' }) : null,
          // (round 7) a riser of its own size off its duct - the drawing's "30"x12" EA UP" off a 30x14 header
          r.kind === 'riser' && r.which && e?.k === 'riser' ? this.row('Riser size', e.riserSize ? sizeText(e.riserSize) : '', (t) => {
            const w = { run: run.id, which: r.which };
            if (/^(none|-|—)?$/i.test(t.trim())) return !!this.apply(`${run.id}'s riser its duct's size`, (j) => setRiserSize(j, w, null));
            const z = parseSize(t);
            if (!z) throw new Error(`"${t}" is not a size, such as 30x12 or 14Ø`);
            return !!this.apply(`${run.id}'s riser ${sizeText(z)}`, (j) => setRiserSize(j, w, z));
          }, { tip: 'Its own size up the riser, such as 30x12: a transition up into it (blank: the duct\'s size)', placeholder: sizeText(run.segs[seg].size) }) : null,
          ...(r.kind === 'riser' && r.which ? this.roofTopRows(run, r.which) : []),
          r.kind === 'collar' ? sizeRow('Branch size', run.segs[seg].size, [{ run: run.id, kind: 'straight', seg }]) : null,
          // (round 136) which face of its main the tap leaves: the branch's heights follow it
          r.kind === 'collar' && e?.k === 'tap' ? this.selectRow('Leaves', [['side', 'Side of the duct'], ['top', 'Top of the duct'], ['bottom', 'Bottom of the duct']], e.face || 'side', (v) => !!this.apply(`${run.id} taps the ${v === 'side' ? 'side' : v} of ${e.on || 'its main'}`, (j) => setTapFace(j, { run: run.id, kind: 'collar', which: r.which }, v), { picks: () => this.picks })) : null,
          // (round duct: any angle round it; a reader's guess of top or bottom says so, to check)
          r.kind === 'collar' && e?.k === 'tap' && (e.face || e.angle != null) ? this.row('Angle round', e.angle != null ? String(e.angle) : e.face === 'bottom' ? '180' : '0', (t) => !!this.apply(`${run.id} taps ${t}° round ${e.on || 'its main'}`, (j) => setTapFace(j, { run: run.id, kind: 'collar', which: r.which }, t.trim() === '' ? 'side' : t.trim())), { tip: `Round duct only: degrees round the main where the tap leaves it - 0 top, 90 left looking along its run, 180 bottom, 270 right${e.guess ? '. The plan did not say top or bottom: this is a guess, check it' : ''}`, placeholder: '0 to 360' }) : null,
          r.kind === 'collar' && e?.guess ? hint(`Guessed: the plan does not say whether ${run.id} leaves the top or the bottom of ${e.on || 'its main'}. Pick Leaves to settle it.`) : null,
          // (round 7) a drop's own bottom - through the floor to the bottom of the slab, a minus - and what its open
          // bottom is made as ("16X16 SA-AL DOWN TO LOWER LEVEL. PROVIDE ... SS MESH SCREEN AT OUTLET")
          ...(r.kind === 'drop' && r.which && e?.k === 'drop' && e.mount !== 'end' ? this.dropRows(run, r, e) : []),
          // what the end is (the end fitting): a cap, an open end, a riser up, a drop down
          r.which && ['cap', 'riser', 'drop'].includes(r.kind) ? this.selectRow('End', Object.entries(END_WORDS).map(([k, w]) => [k, w]), endKind(e) || 'cap', (v) => !!this.apply(`${END_WORDS[v]} on ${run.id}`, (j) => setEnd(j, { run: run.id, which: r.which }, v), { picks: () => [{ key: p.key, ref: { run: run.id, kind: 'line' } }] })) : null,
          ...(r.kind === 'cap' || r.kind === 'collar' ? this.typeRows(r, piece) : []),
          r.kind === 'joint' ? hint('A joint is where two lengths of duct meet; Takeoff Standards sets how long they are.') : null));
        if (r.kind === 'cap' || r.kind === 'collar' || r.kind === 'riser' || r.kind === 'drop') btns.push(button('Move', 'move-translate', () => this.startMove(false), false, r.kind === 'collar' ? 'Slide the branch along its main (M)' : 'Move the end (M)'));
        if (r.kind === 'cap' || r.kind === 'collar') btns.push(turnBtn);
        if (r.kind === 'riser' || r.kind === 'drop') btns.push(turnBtn);
        if (r.kind === 'cap' && EXTENDS.has(run[r.which].k)) btns.push(button('Extend', 'extend', () => this.startExtend(run.id, r.which), false, 'Draw more duct from this end; its last click can connect it to a duct, an end, a box, a unit or an air device (E)'));
        if (r.kind === 'collar') btns.push(button('Make It a Tee', 'duct-tee', () => this.makeTee(run.id, r.which), false, `${e?.on || 'The main'} is cut at the tap and a tee put in (the part after it a line of its own)`));
        if (r.kind === 'collar') btns.push(button('Disconnect', 'unlink', () => this.disconnectPickedNow(), false, `Let ${run.id} go of ${e?.on || 'its main'}: its end is left open at the main's side, drag its connector onto something else to connect it there (D)`));
        btns.push(delBtn);
      }
    }
    out.push(this.fabSection(r));
    out.push(this.scopeSection([r]));
    if (btns.length) out.push(h('div', { class: 'btn-row' }, ...btns));
    return out;
  }

  /**
   * SCOPE: the six tags of what is picked (src/takeoff/scopes.js) — a fitting's are its duct line's. One item: its own
   * tag in the box, what it takes from the job (the drawing: the sheet it was read from) shown greyed when it has none.
   * Several: the tag they share, "varies" where they differ; what is typed goes on all of them, a box emptied takes
   * their own tag off. One undo step each.
   */
  scopeSection(refs) {
    const job = this.job;
    const owners = scopeOwners(job, refs);
    if (!owners.length) return null;
    const items = owners.map((o) => o.item);
    const one = items.length === 1 ? items[0] : null;
    const common = one ? null : commonScope(job, items);
    const who = one ? (one.id || one.tag) : `${items.length} items`;
    // a duct line's system is the DUCT LINE section's System (one field): not asked twice
    const allRuns = owners.every((o) => o.kind === 'run');
    const rows = SCOPE_FIELDS.filter(([key]) => !(key === 'system' && allRuns)).map(([key, label]) => {
      // several: the box holds the tag they all have as their own; what they show without one is greyed (as for one)
      const owns = one ? null : new Set(items.map((it) => scopeText(it.scope?.[key])));
      const text = one ? scopeText(one.scope?.[key]) : owns.size === 1 ? [...owns][0] : '';
      const placeholder = one ? inheritedScope(job, one, key) : common[key] === null ? 'varies' : text ? '' : common[key];
      return editRow(label, text, (t) => {
        // what it already has (typed what it takes from the job): nothing to change, no undo step
        const dry = setScope(clone(job), refs, key, t);
        if (dry.ok && !dry.n) return 'same';
        return !!this.apply(`${label} of ${who}`, (j) => { const r = setScope(j, refs, key, t); return r.ok ? { ok: true } : { ok: false, why: r.reason }; });
      }, { tip: SCOPE_TIPS[key], placeholder, maxlength: SCOPE_MAX, norm: scopeText, allowEmpty: true });
    });
    // folded like a command dialog's group (dialog.js group()): the tags are looked at now and then, and the panel stays
    // as short as it was over the duct; open or folded is kept while AlmostCAD runs
    return this.fold(section('SCOPE', ...rows), 'scopeOpen', 'The drawing, floor, system, change order and user tags AlmostCAM gets with each item');
  }

  /** A section folded like a command dialog's group: its head opens or folds it, kept while AlmostCAD runs (this[key]). */
  fold(g, key, tip) {
    const head = g.querySelector('.dgroup-head');
    const tw = () => iconEl(this[key] ? 'chevron-down' : 'chevron-right', 'tw');
    head.prepend(tw());
    head.title = tip;
    g.classList.toggle('collapsed', !this[key]);
    head.onclick = () => {
      this[key] = !this[key];
      g.classList.toggle('collapsed', !this[key]);
      head.querySelector('.tw').replaceWith(tw());
    };
    return g;
  }

  /**
   * FABRICATION (round 7): what AlmostCAM makes the picked fitting - or the whole duct line - with: the connector on
   * each side, the seam, the slip / drive side, turning vanes, the material and its gauge (DESIGN's DUCT dialog's
   * choices, fab.js). A fitting's first choice is its line's ("TDC (the line's)"), a line's the shop standard. Folded
   * like SCOPE.
   */
  fabSection(r) {
    const job = this.job;
    if (!r?.run || !job.runs.some((x) => x.id === r.run)) return null;
    const own = ownsFab(r);
    const line = lineFab(job, r.run);
    const mine = own ? pieceFab(job, r) : line;
    const material = (own ? mine.material : null) ?? line.material ?? null;
    const word = (f, v) => fabChoices(f, { material }).find((c) => c.key === String(v))?.label || String(v);
    const who = own ? this.nameOf({ ref: r }) : r.run;
    const L = this.ws.fmt.long;
    const rows = fabTargets(job, r).map((f) => {
      if (f.length) {
        // a flange's depth (its side flanged): blank is the line's, else the shop standard
        const theirs = own && line[f.key] != null ? `${L(line[f.key])} (the line's)` : 'Shop standard';
        return this.row(f.panel, mine[f.key] != null ? L(mine[f.key]) : '', (t) => {
          const v = t.trim() ? this.len(t) : null;
          return !!this.apply(`${f.panel} of ${who}`, (j) => setFab(j, [r], f.key, v));
        }, { placeholder: theirs, tip: 'How deep the flange stands (blank: as the line, else the shop standard)' });
      }
      if (f.count) {
        return this.row(f.panel, mine[f.key] ? String(mine[f.key]) : '', (t) => {
          const n = Number(t);
          if (!Number.isInteger(n) || n < 0) throw new Error(`"${t}" is not a whole number`);
          return !!this.apply(`${f.panel} of ${who}`, (j) => setFab(j, [r], f.key, n || null));
        }, { placeholder: '0', tip: 'Turning vanes bought for it: listed with the elbow for AlmostCAM' });
      }
      // (the value first: a narrow panel cuts the end of a choice off)
      const first = own && line[f.key] != null ? `${word(f, line[f.key])} (the line's)` : 'Shop standard';
      const opts = [['', first], ...fabChoices(f, { material }).map((c) => [c.key, c.label])];
      return this.selectRow(f.panel, opts, mine[f.key] != null ? String(mine[f.key]) : '', (v) => !!this.apply(`${f.panel} of ${who}`, (j) => setFab(j, [r], f.key, v || null)));
    });
    const g = section('FABRICATION', ...rows, own ? null : hint(`For all of ${r.run}; a fitting picked on its own can take its own.`));
    return this.fold(g, 'fabOpen', 'The connectors, seam, drive side, construction, material and gauge AlmostCAM makes it with (Shop standard: AlmostCAM\'s shop standards decide)');
  }

  /**
   * FABRICATION for several duct lines picked together (round 7: a lab's exhaust is stainless - every exhaust line had to
   * be picked and set on its own): the choices the lines share, "Varies" where they differ; one picked goes on all.
   */
  manyFabSection(lines) {
    const job = this.job;
    const refs = lines.filter((r) => job.runs.some((x) => x.id === r.run));
    if (refs.length < 2) return null;
    const fabs = refs.map((r) => lineFab(job, r.run));
    const one = (k) => { const v = [...new Set(fabs.map((f) => (f[k] != null ? String(f[k]) : '')))]; return v.length === 1 ? v[0] : null; };
    // (the fields every picked line has: a round line has no rect-only ones)
    const keys = refs.map((r) => new Set(fabTargets(job, r).filter((f) => !f.length && !f.count).map((f) => f.key)));
    const fields = fabTargets(job, refs[0]).filter((f) => !f.length && !f.count && keys.every((ks) => ks.has(f.key)));
    const material = one('material') || null;
    const rows = fields.map((f) => {
      const cur = one(f.key);
      const opts = [...(cur == null ? [['*varies', 'Varies']] : []), ['', 'Shop standard'], ...fabChoices(f, { material }).map((c) => [c.key, c.label])];
      return this.selectRow(f.panel, opts, cur ?? '*varies', (v) => v !== '*varies' && !!this.apply(`${f.panel} of ${refs.length} duct lines`, (j) => setFab(j, refs, f.key, v || null)));
    });
    if (!rows.length) return null;
    const g = section('FABRICATION', ...rows, hint(`For all ${refs.length} lines picked.`));
    return this.fold(g, 'fabOpen', 'The connectors, seam, drive side, construction, material and gauge AlmostCAM makes them with (Shop standard: AlmostCAM\'s shop standards decide)');
  }

  manyProps() {
    if (this.picks.every((p) => p.ref?.hanger)) return this.hangersProps(this.picks.map((p) => p.ref.hanger));
    const refs = this.picks.map((p) => p.ref);
    const runs = new Set(refs.filter((r) => r.run).map((r) => r.run));
    const lines = refs.filter((r) => r.kind === 'line');
    const sized = refs.filter((r) => r.run && ['line', 'straight', 'elbow', 'collar'].includes(r.kind));
    const out = [section('PICKED', infoRows([['Pieces', String(refs.length)], ['Duct lines', runs.size ? [...runs].join(', ') : '']]),
      // only what every picked item has: a size when all are sized duct pieces, heights when all are ducts or boxes
      sized.length === refs.length ? this.row('Size', '', (t) => !!this.apply(`Size of ${sized.length} pieces`, (j) => { const s = this.size(t); for (const r of sized) { const res = resize(j, r.kind === 'collar' ? { run: r.run, kind: 'straight', seg: 0 } : r, s); if (!res.ok) return res; } return { ok: true }; }), { placeholder: 'one size for all', tip: 'The straights, elbows and lines picked take this size' }) : null,
      ...(refs.every((r) => r.run || r.vav) ? this.heightRows(refs, null) : []),
      lines.length === refs.length ? this.systemRow(lines.map((r) => this.job.runs.find((x) => x.id === r.run)).filter(Boolean)) : null,
      lines.length === refs.length ? this.takeoffRow(lines.map((r) => this.job.runs.find((x) => x.id === r.run)).filter(Boolean)) : null,
      // (round 7) air devices picked together: their type, CFM, face and neck at once - a dozen registers
      ...(refs.every((r) => r.terminal && r.part === 'device') ? this.manyDeviceRows(refs) : []))];
    out.push(h('div', { class: 'btn-row' },
      button('Move', 'move-translate', () => this.startMove(false), false, 'Move them together (M)'),
      runs.size ? button('Copy', 'copy', () => this.copyPicked(), false, 'Copy their duct lines to paste them (Ctrl+C): Paste puts them where you point') : null,
      lines.length === refs.length ? button('Copy and Move', 'copy', () => this.startMove(true), false, 'Copy the lines and move the copies (C)') : null,
      disconnectPicked(clone(this.job), refs).ok ? button('Disconnect', 'unlink', () => this.disconnectPickedNow(), false, 'Part them from what they are connected to: nothing is deleted or moved (D)') : null,
      button('Delete', 'delete', () => this.deletePicked(), false, 'Delete them (Delete)')));
    out.splice(1, 0, this.scopeSection(refs));
    // (round 7) several duct lines: their fabrication at once
    if (lines.length === refs.length) { const fab = this.manyFabSection(lines); if (fab) out.splice(1, 0, fab); }
    return out;
  }

  // ================================================================== hangers (0.91.0)
  /** The hangers picked and under the pointer: Map(id -> 'sel' | 'hover'). */
  hangerLook() {
    const m = new Map();
    if (this.hover?.ref?.hanger) m.set(this.hover.ref.hanger, 'hover');
    for (const p of this.picks) if (p.ref?.hanger) m.set(p.ref.hanger, 'sel');
    return m;
  }

  /**
   * A hanger added by hand on a duct line at plan point p (a click with Add Hanger, the sheet's Add Hanger Here), or at
   * `at` inches along it (the AI's add_hanger).
   */
  addHangerHere(runId, p, { at = null } = {}) {
    if (!getHangerTables()) { this.lastWhy = hangerTablesWhy(); toast(this.lastWhy, 'error', 7000); return null; }
    const s = at ?? hangerStation(this.job, runId, p);
    if (s == null) { toast('Click on a duct line', 'info', 2000); return null; }
    let id = null;
    const res = this.apply(`Hanger on ${runId}`, (job) => {
      const hg = job.hangers || { items: [] };
      const used = new Set(hg.items.map((h) => h.id));
      id = `${runId}@${Math.round(s)}`;
      for (let k = 2; used.has(id); k++) id = `${runId}@${Math.round(s)}.${k}`;
      hg.items.push({ id, run: runId, s: Math.round(s * 4) / 4, hand: true });
      job.hangers = hg;
      return { ok: true, made: [] };
    }, { picks: () => (id ? [{ key: `hanger:${id}`, ref: { hanger: id } }] : []) });
    return res ? id : null;
  }

  /** A hanger moved along its duct line to s inches from the line's start: it is the hand's from then on. */
  moveHanger(id, s) {
    const h = this.job?.hangers?.items?.find((x) => x.id === id);
    if (!h) return null;
    const run = this.job.runs.find((r) => r.id === h.run);
    if (!run) return null;
    return this.apply(`Move ${this.ws.hangerList.find((x) => x.id === id)?.label || 'hanger'}`, (job) => {
      const x = job.hangers.items.find((y) => y.id === id);
      x.s = Math.max(0, Math.round(s * 4) / 4);
      x.hand = true;
      return { ok: true, made: [] };
    }, { picks: () => [{ key: `hanger:${id}`, ref: { hanger: id } }] });
  }

  /** Hangers deleted (the check says when a line is left short of hangers; Lay Out Hangers puts them back). */
  deleteHangers(ids) {
    const n = ids.length;
    const name = n === 1 ? (this.ws.hangerList.find((x) => x.id === ids[0])?.label || 'hanger') : `${n} hangers`;
    return this.apply(`Delete ${name}`, (job) => {
      if (!job.hangers) return { ok: true, made: [] };
      job.hangers.items = job.hangers.items.filter((h) => !ids.includes(h.id));
      return { ok: true, made: [] };
    }, { picks: () => [] });
  }

  /** PROPERTIES of one hanger: what it is, worked out from its duct, and where along the line. */
  hangerProps(id) {
    const ws = this.ws, L = ws.fmt.long;
    const item = this.job?.hangers?.items?.find((x) => x.id === id);
    if (!item) return [hint('That hanger is not in the takeoff any more.')];
    const hp = ws.hangerList.find((x) => x.id === id);
    const strap = (k) => (k ? `${k.startsWith('1.5x') ? '1 1/2' : k.split('x')[0]}" ${k.split('x')[1]} ga` : 'size it');
    const title = hp?.type === 'trapeze' ? 'TRAPEZE HANGER' : hp?.type === 'band' ? 'BAND HANGER' : hp?.type === 'strap' ? 'STRAP HANGERS' : 'HANGER';
    const rods = hp?.rods?.length ? `${hp.rods.length > 1 ? `${hp.rods.length} × ` : ''}${rodText(Math.max(...hp.rods.map((r) => r.dia)))}, ${hp.rods.map((r) => L(r.len)).join(' and ')}` : '';
    const rows = [
      ['Hanger', hp?.label || ''],
      ['Duct line', item.run],
      ['Duct', hp?.size ? sizeText(hp.size) : ''],
      hp?.type === 'trapeze' ? ['Trapeze', `${hp.member?.name || 'size it (special)'}, ${L(hp.member?.cut || 0)} long`] : null,
      hp?.type === 'band' ? ['Band', strap(hp.band?.strap)] : null,
      hp?.type === 'strap' && hp.strap ? ['Straps', `${hp.strap.count} × ${strap(hp.strap.size)}, ${L(hp.strap.len)} long`] : null,
      rods ? ['Rods', rods] : null,
      hp?.rods?.length ? ['Up to', `the structure at ${L(hp.structure)}`] : null,
      hp ? ['Carries', `${hp.load} lb of duct`] : null,
      hp ? ['Spacing', `${L(hp.spacing)} at most (${hp.bySpec ? (hp.bySpec === 'the spec' ? 'the spec' : `the spec, ${hp.bySpec}`) : `SMACNA ${hp.source?.[0] || ''}`})`] : null,
      ['Placed', item.hand ? 'by hand (kept when the hangers are laid out again)' : 'by Lay Out Hangers'],
    ].filter(Boolean);
    const along = this.row('Along the line', L(item.s), (t) => !!this.moveHanger(id, this.len(t)), { tip: `How far along ${item.run} from its start: typed, the hanger moves there and is kept there when the hangers are laid out again` });
    const out = [section(title, infoRows(rows), along, hp?.off ? hint('It is not on its duct any more: move it, delete it, or lay out the hangers again.') : hp?.special ? hint(`Past SMACNA's tables: ${hp.special}.`) : null)];
    out.push(h('div', { class: 'btn-row' },
      button('Delete', 'delete', () => this.deleteHangers([id]), false, 'Delete it (Delete)'),
      button('Lay Out Again', 'tk-hanger', () => this.ws.layoutHangersNow([item.run]), false, `Lay out ${item.run}'s hangers again (the ones placed by hand stay)`)));
    return out;
  }

  /** PROPERTIES of several hangers. */
  hangersProps(ids) {
    const items = (this.job?.hangers?.items || []).filter((x) => ids.includes(x.id));
    const runs = [...new Set(items.map((x) => x.run))];
    return [section('HANGERS', infoRows([['Picked', String(items.length)], ['Duct lines', runs.join(', ')], ['Placed by hand', String(items.filter((x) => x.hand).length)]])),
      h('div', { class: 'btn-row' },
        button('Delete', 'delete', () => this.deleteHangers(ids), false, 'Delete them (Delete)'),
        button('Lay Out Again', 'tk-hanger', () => this.ws.layoutHangersNow(runs), false, 'Lay out their lines\' hangers again (the ones placed by hand stay)'))];
  }

  // ================================================================== tools
  endTool() {
    const t = this.tool;
    if (!t) return;
    this.tool = null;
    t.end?.();
    this.clearDraw();
    this.app.updateHint('');
    this.vp.dom.style.cursor = '';
    this.ws.refreshStates();
    this.drawConnectors();
    // (0.70.0) run on a shop drawing's sheet: its tool there ends too
    this.onSheet?.hostEnded?.(t);
  }

  /**
   * Move (or Copy), Free Move on the takeoff: the handle at what is picked - its arrows and flat squares move
   * it, its turn dot (about Z) turns it in plan, its centre ball drags it in the screen's plane; Set Pivot puts what it
   * turns about where it is wanted (drag the handle, or click a connector or a duct) and what was moved stays put.
   * The fields hold the move (X / Y / Z Distance, Z Angle); a preview until OK. turn: open with Z Angle ready to type
   * (Rotate, R). An elbow alone turns the duct after it round its vertex; a tap alone swings its branch round where it
   * taps (the pivot is theirs).
   */
  startMove(copy, { turn = false } = {}) {
    if (!this.picks.length) { toast(`Pick what to ${copy ? 'copy' : turn ? 'turn' : 'move'} first`, 'info'); return; }
    const refs = this.picks.map((p) => p.ref);
    if (copy && !refs.every((r) => r.kind === 'line')) { toast('Copy takes whole duct lines: Tab picks a whole line', 'info', 3500); return; }
    if (refs.some((r) => r.kind === 'tee')) { toast('A tee stays where its ducts meet: move a duct on it (or Make It a Tap)', 'info', 3500); return; }
    // (Copy's lines are kept to paste as well: Ctrl+V puts more of them where you point)
    if (copy) this.copyPicked({ quiet: true });
    this.endTool();
    const ws = this.ws, app = this.app;
    const base = clone(ws.job);
    const pieces = this.picks.map((p) => ws.scene.itemBox(p.key)).filter((b) => b && !b.isEmpty());
    const c = new THREE.Vector3();
    const pts = this.picks.map((p) => { const pc = this.pieceOf(p.ref); return pc ? (pc.at || (pc.a && pc.b ? pc.a.map((v, i) => (v + pc.b[i]) / 2) : null)) : null; }).filter(Boolean);
    if (pts.length) c.set(...pts.reduce((a, q) => a.map((v, i) => v + q[i] / pts.length), [0, 0, 0]));
    else if (pieces.length) pieces[0].getCenter(c);
    // the pivot: an elbow alone turns about its vertex, a tap alone about where it taps; else the middle of what is picked
    const one = refs.length === 1 && refs[0].run ? refs[0] : null;
    const oneRun = one ? base.runs.find((r) => r.id === one.run) : null;
    const ownPivot = !copy && oneRun && (one.kind === 'elbow' || one.kind === 'collar');
    let P = [c.x, c.y, c.z];
    if (ownPivot) { const q = one.kind === 'elbow' ? oneRun.pts[one.vtx] : one.which === 'end' ? oneRun.pts[oneRun.pts.length - 1] : oneRun.pts[0]; P = [q[0], q[1], c.z]; }
    // an air device alone turns about its own spot (it has no way round of its own: it stays where it is)
    const oneDev = refs.length === 1 && refs[0].terminal ? base.terminals.find((t) => t.tag === refs[0].terminal) : null;
    if (oneDev) P = [oneDev.xy[0], oneDev.xy[1], c.z];
    // (round 7) a box alone too: turned round on its spot it stays over the box the drawing shows (it swung about its
    // casing's middle and moved off it)
    const oneBox = refs.length === 1 && refs[0].vav ? base.vavs.find((v) => v.tag === refs[0].vav) : null;
    if (oneBox?.xy) P = [oneBox.xy[0], oneBox.xy[1], c.z];
    const d = [0, 0, 0];
    let ang = 0;
    const tool = { kind: copy ? 'copy' : 'move' };
    const dlg = new CommandDialog(app, {
      title: copy ? 'COPY' : 'MOVE', icon: copy ? 'copy' : 'move-translate',
      onOK: () => { tool.ok = true; },
      onCancel: () => {},
    });
    // (as JDcad's Free Move: Set Pivot, then the fields)
    let settingPivot = false;
    const pivotBtn = h('button', { title: 'Set Pivot', 'aria-label': 'Set Pivot', onclick: () => togglePivot() }, iconEl('set-pivot'));
    if (!ownPivot && !oneDev && !oneBox) dlg.custom(h('div', { class: 'seg seg-one' }, pivotBtn), 'Set Pivot');
    const fx = dlg.value('dx', 'X Distance', { kind: 'length', expr: '0 in' });
    const fy = dlg.value('dy', 'Y Distance', { kind: 'length', expr: '0 in' });
    const fz = dlg.value('dz', 'Z Distance', { kind: 'length', expr: '0 in' });
    const fa = dlg.value('az', 'Z Angle', { kind: 'angle', expr: '0 deg' });
    dlg.info(copy ? 'The copies keep their sizes and heights; a branch copied without its main is left with an open end. The turn dot turns the copies in plan.'
      : ownPivot ? (one.kind === 'elbow' ? 'Turning an elbow swings the duct after it round the elbow (its angle changes); the duct after it comes along.' : 'Turning a tap swings its branch round where it taps on the main.')
        : 'The ducts on each side stretch to stay connected. The turn dot turns it in plan about the pivot (Set Pivot moves it). Moved up or down, offsets are made where it meets what stays.');
    const frame = () => {
      const a = (ang * Math.PI) / 180;
      return { o: [P[0] + d[0], P[1] + d[1], P[2] + d[2]], x: [Math.cos(a), Math.sin(a), 0], y: [-Math.sin(a), Math.cos(a), 0], z: [0, 0, 1] };
    };
    /** The move made on a job: turned about the pivot, then moved by d. -> edit result */
    const make = (job) => {
      if (copy) {
        const res = copyLines(job, refs.map((r) => r.run), d, { allowSame: !!ang });
        if (res.ok === false || !ang) return res;
        const t = rotate(job, res.made.map((id) => ({ run: id, kind: 'line' })), ang, [P[0] + d[0], P[1] + d[1]]);
        return t.ok === false ? t : res;
      }
      if (ang) { const t = rotate(job, refs, ang, [P[0], P[1]]); if (t.ok === false) return t; }
      if (d[0] || d[1] || d[2]) return move(job, refs, d);
      return { ok: true, made: [], gone: [] };
    };
    let manip = null;
    const preview = () => {
      const job = clone(base);
      const res = make(job);
      if (res.ok !== false) ws.showJob(job);
      dlg.message(res.ok === false && (ang || d.some(Boolean)) ? res.why : '', 'error');
      manip?.set(frame());
    };
    const write = () => {
      [fx, fy, fz].forEach((f, i) => { const t = app.fmtLen(d[i]); if (f.expr !== t) f.expr = t; });
      const at = `${Math.round(ang * 100) / 100} deg`;
      if (fa.expr !== at) fa.expr = at;
    };
    const fromFields = () => { d[0] = fx.ok ? fx.value : 0; d[1] = fy.ok ? fy.value : 0; d[2] = fz.ok ? fz.value : 0; ang = fa.ok ? fa.value : 0; preview(); };
    dlg.onChange(() => fromFields());
    /** Put the pivot under the handle's spot q (where it shows, moved): what was moved stays where it is. */
    const pivotTo = (q) => {
      const a = (ang * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
      const delta = [q[0] - (P[0] + d[0]), q[1] - (P[1] + d[1]), q[2] - (P[2] + d[2])];
      // P2 = P + R^-1 delta, d2 = d + delta - R^-1 delta
      const u = [delta[0] * cs + delta[1] * sn, -delta[0] * sn + delta[1] * cs, delta[2]];
      P = [P[0] + u[0], P[1] + u[1], P[2] + u[2]];
      d[0] += delta[0] - u[0]; d[1] += delta[1] - u[1];
      write();
      preview();
    };
    let start = null;
    manip = new TriadManip(app, {
      frame: frame(), parts: { arrows: true, planes: true, rings: [2], center: true },
      onStart: () => { start = { d: d.slice(), ang, f: frame(), o: frame().o }; },
      onDrag: (hd, v, info) => {
        const snap = (x) => (info.shift ? x : snapTo(x, LEN_STEP));
        if (hd.kind === 'ring') {
          if (settingPivot) return;
          // whole degrees; Shift: tenths (as JDcad's Move)
          ang = start.ang + (info.shift ? Math.round(v[0] * 10) / 10 : Math.round(v[0]));
          write();
          preview();
          return;
        }
        const ax = [start.f.x, start.f.y, start.f.z];
        const w = [0, 0, 0];
        const addAlong = (k, t) => { for (let i = 0; i < 3; i++) w[i] += ax[k][i] * t; };
        if (hd.kind === 'axis') addAlong(hd.axes[0], v[0]);
        else if (hd.kind === 'plane') { addAlong(hd.axes[0], v[0]); addAlong(hd.axes[1], v[1]); }
        else for (let k = 0; k < 3; k++) addAlong(k, v[k]);
        if (settingPivot) { pivotTo(start.o.map((o, i) => o + w[i])); start = { d: d.slice(), ang, f: frame(), o: frame().o }; return; }
        for (let i = 0; i < 3; i++) d[i] = snap(start.d[i] + w[i]);
        write();
        preview();
      },
    });
    tool.manip = manip;
    tool.togglePivot = () => togglePivot();
    const togglePivot = () => {
      settingPivot = !settingPivot;
      pivotBtn.classList.toggle('on', settingPivot);
      pivotBtn.replaceChildren(iconEl(settingPivot ? 'check' : 'set-pivot'));
      pivotBtn.title = settingPivot ? 'Done' : 'Set Pivot';
      manip.setPivotLook(settingPivot);
      app.updateHint(settingPivot ? 'Set Pivot: drag the handle, or click a connector or a duct to put the pivot there; ✓ when done' : hintText);
    };
    const gizmoWas = this.vp.groups.gizmo.visible;
    this.vp.groups.gizmo.visible = true;
    tool.pointerDown = (info) => manip.pointerDown(info);
    tool.move = (info) => { manip.pointerMove(info); };
    tool.up = () => manip.pointerUp();
    // Set Pivot: a click on a connector (its spot) or on a duct (its centre line there, at its height)
    tool.click = (info) => {
      if (!settingPivot) return;
      const conn = this.connectorAt(info.x, info.y, this.connectorList(), { px: 16 });
      if (conn) { pivotTo(conn.at); return; }
      const hit = this.hitAt(info.x, info.y);
      if (!hit) return;
      const pc = hit.piece >= 0 ? ws.tm.item(hit.key).pieces[hit.piece] : null;
      let q = hit.point;
      if (pc?.a && pc?.b) {
        const ab = pc.b.map((v, i) => v - pc.a[i]), L2 = ab.reduce((x, v) => x + v * v, 0);
        const t = L2 > 0 ? Math.max(0, Math.min(1, ab.reduce((x, v, i) => x + v * (hit.point[i] - pc.a[i]), 0) / L2)) : 0;
        q = pc.a.map((v, i) => v + ab[i] * t);
      } else if (pc?.at) q = pc.at;
      pivotTo(q);
    };
    tool.end = () => {
      manip.dispose();
      this.vp.groups.gizmo.visible = gizmoWas;
      if (dlg.el.isConnected) dlg.close(true);
      if (tool.ok && (d[0] || d[1] || d[2] || ang)) {
        const n = refs.length;
        const what = n === 1 ? this.nameOf(this.picks[0]) : `${n} pieces`;
        const verb = copy ? 'Copy' : d.some(Boolean) ? (ang ? 'Move and turn' : 'Move') : 'Turn';
        ws.showJob(null);
        this.apply(`${verb} ${what}`, make, {
          picks: (res) => (copy ? res.made.map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })) : this.picks),
        });
      } else ws.showJob(null);
    };
    // OK and Cancel close the dialog: the tool ends with it
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => { close(silent); if (this.tool === tool) this.endTool(); };
    this.tool = tool;
    this.vp.dom.style.cursor = '';
    const hintText = copy ? 'Drag an arrow, a square or the turn dot, or type how far; OK copies' : 'Drag an arrow, a square or the turn dot (it turns in plan), or type how far; OK moves';
    this.app.updateHint(hintText);
    this.ws.refreshStates();
    if (turn) setTimeout(() => { fa.el.focus(); fa.el.select(); });
  }

  /**
   * The pointer over the canvas itself, not over a panel or a dialog on it (a drag carried over PROPERTIES and let go
   * there leaves things as they were: what is under the panel cannot be seen).
   */
  overCanvas(info) {
    if (this.onSheet) return this.onSheet.overSheet(info);
    const e = info?.e;
    if (!e || typeof e.clientX !== 'number' || typeof document === 'undefined') return true;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return !el || el === this.vp.dom || el.id === 'overlay' || !!el.classList?.contains('rw-frame');
  }

  /** A plan point at height z under the pointer. */
  planAt(x, y, z) {
    if (this.onSheet) return this.onSheet.sheetPlanAt(x, y, z);
    const p = this.vp.framePoint(x, y, { o: [0, 0, z], n: [0, 0, 1] });
    return p ? [p.x, p.y] : null;
  }

  /** Split or Add Branch: a click on a straight (the one picked, or any). */
  startPointTool(kind) {
    this.endTool();
    const tool = { kind };
    tool.hintText = kind === 'split' ? 'Click on a straight where it splits (Esc stops)' : kind === 'accessory' ? 'Click on a straight where the damper goes (Esc stops; its Type changes it after)' : kind === 'hanger' ? 'Click on a duct where a hanger goes: one each click (Esc stops)' : kind === 'vert' ? 'Click on a round straight where the vertical offset goes (Esc stops)' : 'Click on a straight where the branch taps on (Esc stops)';
    // (0.91.0) a hanger goes on a straight or a transition
    const fits = (hit) => !!hit && (hit.ref.kind === 'straight' || (kind === 'hanger' && hit.ref.kind === 'transition'));
    // (round 7) only ducts are looked for: one under a unit on the roof is reached through it; and an accessory goes on
    // a riser alone's riser where it is clicked
    const straightAt = (info) => {
      const hit = this.hitAt(info.x, info.y, { skip: (k) => !String(k || '').startsWith('run:') });
      if (hit && kind === 'accessory' && hit.ref.kind === 'riser') {
        const pc = this.ws.tm.item(hit.key)?.pieces?.[hit.piece];
        if (pc?.alone && pc.kind === 'straight') return { ...hit, ref: { run: hit.ref.run, kind: 'straight', seg: pc.seg ?? 0 } };
      }
      return hit;
    };
    tool.move = (info) => {
      const hit = straightAt(info);
      const ok = fits(hit);
      this.vp.dom.style.cursor = ok ? 'crosshair' : '';
      this.clearDraw();
      if (ok) this.drawMark([hit.point[0], hit.point[1], hit.point[2]]);
    };
    tool.click = (info) => {
      const hit = straightAt(info);
      if (!fits(hit)) { toast(kind === 'hanger' ? 'Click on a straight or a transition' : 'Click on a straight duct', 'info', 2000); return; }
      if (kind === 'hanger') {
        // (the tool stays on: one hanger each click)
        this.addHangerHere(hit.ref.run, [hit.point[0], hit.point[1]]);
        this.tool = tool;
        this.app.updateHint(tool.hintText);
        return;
      }
      if (kind === 'vert') {
        this.endTool();
        this.apply(`Vertical offset on ${hit.ref.run}`, (job) => addVertOffset(job, hit.ref, [hit.point[0], hit.point[1]]), { picks: () => this.picks });
        return;
      }
      if (kind === 'split') {
        this.endTool();
        this.apply(`Split ${hit.ref.run}`, (job) => splitAt(job, hit.ref, [hit.point[0], hit.point[1]]), { picks: () => [] });
        return;
      }
      if (kind === 'accessory') {
        // which accessory: every one AlmostCAM has for the duct's shape (and the bought ones), picked from a list where
        // you clicked - a damper first
        const size = this.job.runs.find((x) => x.id === hit.ref.run)?.segs[hit.ref.seg]?.size;
        const types = accessoryChoices(size);
        this.endTool();
        // (a volume damper takes no length of its own: it goes in the joint of straight it falls in)
        // (the point's height too: on a riser alone it says where on the riser it goes)
        const put = (type) => this.apply(`${accessoryLabel(type)} in ${hit.ref.run}`, (job) => addAccessory(job, hit.ref, [hit.point[0], hit.point[1], hit.point[2]], type, VOLUME_DAMPERS.has(type) ? null : accessoryLength(type, this.ws.std)), {
          picks: (res) => [{ key: `run:${hit.ref.run}`, ref: { run: hit.ref.run, kind: 'accessory', acc: res.acc } }],
        });
        // (a grille is no accessory, but it is looked for here: on the end of the line, when this straight is its end)
        const hr = this.job.runs.find((x) => x.id === hit.ref.run);
        const gend = hr && [hit.ref.seg === 0 ? 'start' : null, hit.ref.seg === hr.segs.length - 1 ? 'end' : null].find((w) => w && EXTENDS.has(hr[w].k));
        const box = this.vp.dom.getBoundingClientRect();
        const at = info.e && Number.isFinite(info.e.clientX) ? { x: info.e.clientX, y: info.e.clientY } : { x: box.left + info.x, y: box.top + info.y };
        if (types.length <= 1 && !gend) { put(types[0] || defaultAccessory(size)); return; }
        showMenu([{ head: 'Accessory' }, ...types.map((type) => ({ label: accessoryLabel(type), icon: ACC_ICON[accessoryKind(type)] || 'duct-damper', action: () => put(type) })),
          ...(gend ? [{ sep: true }, { label: 'Grille on End', icon: 'tk-grille', action: () => setTimeout(() => this.deviceOnEnd(hr.id, gend, at), 0) }] : [])], at);
        return;
      }
      this.startBranchAt(hit.ref, hit.point, hit.point[2]);
    };
    this.tool = tool;
    this.app.updateHint(tool.hintText);
  }

  /** (0.104.0) Mark Rated Wall: click one end of the wall on the sheet, then the other (Shift: any angle), then its rating. */
  startWallTool() {
    this.endTool();
    const z = this.job.heights?.ceiling ?? 108;
    const tool = { kind: 'wall' };
    let a = null, cur = null;
    const at = (info) => {
      const q = this.planAt(info.x, info.y, z);
      if (!q) return null;
      if (info.e?.shiftKey) return [q[0], q[1]];
      if (!a) return [Math.round(q[0]), Math.round(q[1])];
      // (along the sheet's axes when the click is near one, else any angle; whole inches)
      const dx = q[0] - a[0], dy = q[1] - a[1], ang = Math.atan2(dy, dx), step = Math.PI / 2, snap = Math.round(ang / step) * step;
      const L = Math.hypot(dx, dy);
      return Math.abs(ang - snap) < 0.05 ? [a[0] + Math.round(Math.cos(snap) * L), a[1] + Math.round(Math.sin(snap) * L)] : [Math.round(q[0]), Math.round(q[1])];
    };
    const show = () => {
      this.clearDraw();
      if (a) this.drawLeg([a, ...(cur ? [cur] : [])], z);
      if (a && cur) this.app.updateHint(`${this.ws.fmt.long(Math.hypot(cur[0] - a[0], cur[1] - a[1]))} — click the wall's other end (Esc stops)`);
    };
    tool.move = (info) => { cur = at(info); this.vp.dom.style.cursor = 'crosshair'; show(); };
    tool.click = (info) => {
      const q = at(info);
      if (!q) return;
      if (!a) { a = q; cur = null; show(); this.app.updateHint("Click the wall's other end (Esc stops)"); return; }
      if (Math.hypot(q[0] - a[0], q[1] - a[1]) < 1) { toast('The wall\'s two ends are less than an inch apart', 'info', 2000); return; }
      const ends = { a, b: q };
      this.endTool();
      wallDialog(this.ws, null, ends, () => {});
    };
    tool.end = () => this.clearDraw();
    this.tool = tool;
    this.app.updateHint("Click one end of the rated wall on the sheet (Esc stops)");
  }

  /** A new branch tapped on a straight at a plan point, drawn from there (Add Branch's click, the sheet's Add Branch Here). */
  startBranchAt(ref, point, z0 = null) {
    const run = this.job.runs.find((r) => r.id === ref.run);
    const seg = run?.segs[ref.seg];
    if (!seg) return;
    const p = [point[0], point[1]];
    const z = seg.z ?? z0 ?? (this.job.heights?.ceiling ?? 108) + 18;
    const sz = branchSize(seg.size);
    this.endTool();
    this.startDraw({ from: p, z, size: sz, preview: (job, pts) => addBranch(job, run.id, p, pts, sz), onDone: (pts) => {
      this.apply(`Add branch on ${run.id}`, (job) => addBranch(job, run.id, p, pts, sz), {
        picks: (res) => res.made.map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })),
      });
    } });
  }

  /** Extend with what is picked (an end cap, the straight at an end), else a click on one. */
  startExtendTool() {
    const p = this.picks.length === 1 ? this.picks[0] : null;
    const endOf = (ref, at) => {
      const run = this.job.runs.find((r) => r.id === ref.run);
      if (!run) return null;
      const ok = (w) => (w && EXTENDS.has(run[w].k) ? w : null);
      if (ref.kind === 'cap') return ok(ref.which);
      if (ref.kind !== 'straight') return null;
      const n = run.segs.length;
      if (n > 1) return ok(ref.seg === 0 ? 'start' : ref.seg === n - 1 ? 'end' : null);
      if (n === 1 || (ref.seg !== 0 && ref.seg !== n - 1)) {
        if (n > 1 && ref.seg !== 0 && ref.seg !== n - 1) return null;
        // one straight: the end nearer the click (or the open one)
        if (!at) return ok(EXTENDS.has(run.end.k) ? 'end' : 'start');
        const a = run.pts[0], b = run.pts[run.pts.length - 1];
        const near = Math.hypot(at[0] - a[0], at[1] - a[1]) < Math.hypot(at[0] - b[0], at[1] - b[1]) ? 'start' : 'end';
        return ok(near) || ok(near === 'start' ? 'end' : 'start');
      }
      return null;
    };
    const which = p?.ref.run ? endOf(p.ref, this.pickAt?.key === p.key ? this.pickAt.point : null) : null;
    if (which) { this.startExtend(p.ref.run, which); return; }
    this.endTool();
    const tool = { kind: 'extend' };
    tool.move = (info) => {
      const hit = this.hitAt(info.x, info.y);
      const ok = hit?.ref.run && endOf(hit.ref, hit.point);
      this.vp.dom.style.cursor = ok ? 'crosshair' : '';
    };
    tool.click = (info) => {
      const hit = this.hitAt(info.x, info.y);
      const w = hit?.ref.run && endOf(hit.ref, hit.point);
      if (!w) { toast('Click an end cap, or the straight at a capped or open end of a duct', 'info', 2500); return; }
      this.startExtend(hit.ref.run, w);
    };
    this.tool = tool;
    this.app.updateHint('Click the end to draw from: an end cap or the straight at the end (Esc stops)');
  }

  /** (round 7) The end of a line of one straight nearer where it was picked (null: not picked by a click on it). */
  endNearPick(p, run) {
    const at = this.pickAt?.key === p.key ? this.pickAt.point : null;
    if (!at) return null;
    const a = run.pts[0], b = run.pts[run.pts.length - 1];
    return Math.hypot(at[0] - a[0], at[1] - a[1]) <= Math.hypot(at[0] - b[0], at[1] - b[1]) ? 'start' : 'end';
  }

  /** Extend: draw more duct from a run's end. */
  startExtend(runId, which) {
    const run = this.job.runs.find((r) => r.id === runId);
    if (!run) return;
    this.endTool();
    // Draw Duct from a connector: the duct carries the line on (its last click can connect it)
    this.startDuct({ from: { run: runId, which } });
  }

  /** Draw duct in plan from a point: a click places a point, Enter (or a click on the last one) finishes, Esc stops. */
  startDraw({ from, z, dir = null, onDone, preview = null }) {
    const pts = [];
    // preview(job, pts): the edit the drawing makes, drawn on a copy as it goes (the real duct, not a line)
    const base = preview ? clone(this.ws.job) : null;
    let frame = 0;
    const draw3d = () => {
      frame = 0;
      const list = [...pts, ...(cur ? [cur] : [])];
      if (!list.length) { this.ws.showJob(null); return; }
      const j = clone(base);
      const res = preview(j, list);
      // (the duct being drawn is not checked: its loose end is no problem yet)
      if (res?.ok !== false) this.ws.showJob(j, { checks: false }); else this.ws.showJob(null);
    };
    const tool = { kind: 'draw' };
    let cur = null;
    const last = () => (pts.length ? pts[pts.length - 1] : from);
    const prevDir = () => (pts.length > 1 ? [pts[pts.length - 1][0] - pts[pts.length - 2][0], pts[pts.length - 1][1] - pts[pts.length - 2][1]] : pts.length === 1 ? [pts[0][0] - from[0], pts[0][1] - from[1]] : dir || [1, 0]);
    const place = (info) => {
      const q = this.planAt(info.x, info.y, z);
      if (!q) return null;
      const a = last();
      const v = [q[0] - a[0], q[1] - a[1]];
      let L = Math.hypot(v[0], v[1]);
      if (L < 1) return null;
      let ang = Math.atan2(v[1], v[0]);
      if (!info.e?.shiftKey) {
        // turns in 15 degree steps from the duct before; lengths on whole inches
        const b = prevDir();
        const ref = Math.atan2(b[1], b[0]);
        const step = (ANG_STEP * Math.PI) / 180;
        ang = ref + Math.round((ang - ref) / step) * step;
        L = Math.max(1, Math.round(L));
      }
      return [a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L];
    };
    const show = () => {
      this.clearDraw();
      const line = [from, ...pts, ...(cur ? [cur] : [])];
      { const n = line.length; this.drawLeg(line, z, { prev: n > 2 ? [line[n - 2][0] - line[n - 3][0], line[n - 2][1] - line[n - 3][1]] : dir ? [dir[0], dir[1]] : null }); }
      if (cur) {
        const a = last();
        const L = Math.hypot(cur[0] - a[0], cur[1] - a[1]);
        const b = prevDir();
        const turn = Math.round((Math.atan2(cur[1] - a[1], cur[0] - a[0]) - Math.atan2(b[1], b[0])) * 180 / Math.PI);
        const t = ((turn + 540) % 360) - 180;
        this.app.updateHint(`${this.ws.fmt.long(L)}${t ? `, turning ${Math.abs(t)}°` : ''} — click places it, Enter finishes, Backspace takes the last back, Esc stops`);
      }
      if (preview && !frame) frame = requestAnimationFrame(draw3d);
    };
    // (0.70.0) a length typed (and an angle): the next point that far along
    const typed = typedLength(this, {
      last,
      toward: () => (cur ? [cur[0] - last()[0], cur[1] - last()[1]] : prevDir()),
      push: (q) => { pts.push(q); cur = null; show(); this.app.updateHint('Point placed: click the next turn, type another length, or Enter to finish'); },
    });
    tool.move = (info) => { cur = place(info); this.vp.dom.style.cursor = 'crosshair'; show(); typed.say(); };
    tool.click = (info) => {
      const q = place(info);
      if (!q) { if (pts.length) finish(); return; }
      pts.push(q);
      show();
    };
    tool.key = (e) => {
      if (typed.key(e)) return true;
      if (e.key === 'Enter') { finish(); return true; }
      if (e.key === 'Backspace') { pts.pop(); show(); return true; }
      return false;
    };
    const finish = () => {
      const list = pts.slice();
      this.endTool();
      if (!list.length) { toast('Nothing drawn', 'info', 1800); return; }
      onDone(list);
    };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); if (preview) this.ws.showJob(null); };
    this.tool = tool;
    this.app.updateHint('Click where the duct goes (it turns in 15° steps; Shift: any angle), Enter finishes, Esc stops');
  }

  // the tool's drawing: the shared overlay (src/view/drawlayer.js); on a shop drawing's sheet the sheet draws it
  clearDraw() {
    if (this.onSheet) { this.onSheet.sheetClearDraw(); return; }
    this.drawing.clear();
  }
  drawLine(pts, { marks = true, color = null, width = 1 } = {}) {
    if (this.onSheet) { this.onSheet.sheetDrawLine(pts, { marks, color }); return; }
    this.drawing.line(pts, { marks, color, width });
  }
  drawMark(p) {
    if (this.onSheet) { this.onSheet.sheetDrawMark(p); return; }
    this.drawing.mark(p);
  }

  /**
   * (0.108.0) A run of plan points at height z with the drawing cue on its last leg (src/view/legcue.js): the leg takes the red / green
   * of level / plumb when it is exactly so, with the run-on, the Horizontal / Vertical symbol, the Perpendicular symbol in the corner
   * when it turns 90 degrees from `prev` (the direction of the leg before, null when not known) and the length and angle as words.
   * In 3D the cue goes in the draw layer; on a sheet the sheet draws it through each plan view (sheetDrawCue).
   */
  drawLeg(line, z, { prev = null } = {}) {
    const n = line.length;
    const P = (q) => [q[0], q[1], z];
    if (n < 2) return;
    const a = line[n - 2], b = line[n - 1], tint = legTint(a, b);
    if (tint) {
      // (the earlier legs in the tool's colour with their marks; the last leg in the tint, its far end marked as before)
      if (n > 2) this.drawLine(line.slice(0, -1).map(P)); else this.drawMark(P(a));
      this.drawLine([P(a), P(b)], { marks: false, color: parseInt(tint.slice(1), 16), width: LEG_TINT_PX });
      this.drawMark(P(b));
    } else this.drawLine(line.map(P));
    const fmt = (L) => this.ws.fmt.long(L);
    if (this.onSheet) { this.onSheet.sheetDrawCue({ a: [a[0], a[1]], b: [b[0], b[1]], prev, fmt }); return; }
    const k = this.vp.nav.worldPerPixel(new THREE.Vector3(b[0], b[1], z));
    paintLeg3d(this.drawing, legCue(a, b, { prev, unitsPerPx: k, fmt }), { z, unitsPerPx: k });
  }

  /**
   * A grille, register or diffuser on a line's open or capped end: a list of the schedule's types of the line's system
   * (a grille of no type when there is none) where `at` is (a button's box, or a point on screen).
   */
  deviceOnEnd(runId, which, at = null) {
    const run = this.job.runs.find((x) => x.id === runId);
    if (!run) return;
    const word0 = (type) => (type && this.job.types?.[type]?.kind !== 'grille' && run.sys === 'SA' ? `Diffuser ${type}` : type ? `Grille ${type}` : 'Grille');
    const put = (type) => this.apply(`${word0(type)} on ${runId}`, (j) => addDeviceOnEnd(j, { run: runId, which }, type), {
      picks: (res) => (res.tag ? [{ key: `terminal:${res.tag}`, ref: { terminal: res.tag, part: 'device' } }] : []),
    });
    const word = (t) => [t.kind === 'grille' ? 'grille' : 'diffuser', t.face ? sizeText(t.face) : '', t.neck ? `(${sizeText(t.neck)} neck)` : '', t.mount === 'side' ? 'on the duct end' : ''].filter(Boolean).join(' ');
    const types = Object.values(this.job.types || {}).filter((t) => t.service === run.sys && !t.openEnd).sort((a, b) => a.letter.localeCompare(b.letter));
    const items = types.length ? types.map((t) => ({ label: `${t.letter}: ${word(t)}`, icon: t.kind === 'grille' ? 'tk-grille' : 'tk-diffuser', action: () => put(t.letter) }))
      : [{ label: 'Grille (no type on the schedule)', icon: 'tk-grille', action: () => put(null) }];
    const pt = at || lastPress;
    const x = pt?.left ?? pt?.x ?? 200, y = pt ? (pt.bottom ?? pt.y) : 200;
    showMenu([{ head: 'Grille on End' }, ...items], { x, y });
  }

  /** An end cap on a line's open end. */
  capEnd(runId, which) {
    return this.apply(`Cap on ${runId}`, (j) => setEnd(j, { run: runId, which }, 'cap'), { picks: () => [{ key: `run:${runId}`, ref: { run: runId, kind: 'cap', which } }] });
  }

  // ================================================================== on a shop drawing's sheet (0.69.0)
  /** Split a straight at a plan point p (the sheet's Split Here, a click with Split on the sheet). */
  splitHere(ref, p) {
    return this.apply(`Split ${ref.run}`, (job) => splitAt(job, ref, [p[0], p[1]]), { picks: () => [] });
  }
  /** An accessory put in a straight at plan point p: `type`, or (none) picked from a list where the pointer is (`at`). */
  accessoryHere(ref, p, { at = null, type = null } = {}) {
    const size = this.job?.runs.find((x) => x.id === ref.run)?.segs[ref.seg]?.size;
    if (type) return this.putAccessory(ref, p, type);
    const types = accessoryChoices(size);
    if (types.length <= 1) return this.putAccessory(ref, p, types[0] || defaultAccessory(size));
    showMenu([{ head: 'Accessory' }, ...types.map((t) => ({ label: accessoryLabel(t), icon: ACC_ICON[accessoryKind(t)] || 'duct-damper', action: () => this.putAccessory(ref, p, t) }))], at || lastPress || { x: 200, y: 200 });
    return null;
  }
  putAccessory(ref, p, type) {
    // (a volume damper takes no length of its own: it goes in the joint of straight it falls in)
    return this.apply(`${accessoryLabel(type)} in ${ref.run}`, (job) => addAccessory(job, ref, [p[0], p[1]], type, VOLUME_DAMPERS.has(type) ? null : accessoryLength(type, this.ws.std)), {
      picks: (res) => [{ key: `run:${ref.run}`, ref: { run: ref.run, kind: 'accessory', acc: res.acc } }],
    });
  }
  /** Turn what is picked by deg in plan about its own spot (the sheet's Rotate 90°): an air device, a box or a unit alone. */
  turnPicked(deg) {
    const p = this.picks.length === 1 ? this.picks[0] : null;
    const r = p?.ref, job = this.job;
    const it = !r ? null : r.terminal ? job.terminals.find((t) => t.tag === r.terminal) : r.vav ? job.vavs.find((v) => v.tag === r.vav) : r.equipment ? job.equipment.find((e) => e.tag === r.equipment) : null;
    if (!it?.xy) { toast('Pick an air device, a box or a unit to turn', 'info', 3000); return null; }
    return this.apply(`Rotate ${this.nameOf(p)} ${deg > 0 ? '90°' : '90° clockwise'}`, (j) => rotate(j, [r], deg, [it.xy[0], it.xy[1]]), { picks: () => this.picks });
  }

  /**
   * The right-click menu of a piece on a shop drawing's plan (DRAWING's ductsheet.js; the click picked it): the fixes
   * that need no 3D view - its type, at the spot clicked (hit.p, plan inches) Split Here and a damper, its line's ends,
   * a tap or a tee, Rotate 90°, Disconnect - and Delete. TAKEOFF's own right-click is contextItems.
   */
  sheetItems(hit, { at = null } = {}) {
    const P = this.picks;
    if (!this.ws.job || !P.length) return [];
    const job = this.job;
    const one = P.length === 1 ? P[0] : null;
    const r = one?.ref || null;
    const run = r?.run ? job.runs.find((x) => x.id === r.run) : null;
    const items = [{ label: 'Properties', icon: 'gear', action: () => { this.propsClosed = false; this.renderProps(); } }];
    // (the line it is on, as Tab picks it)
    if (one && run && r.kind !== 'line') items.push({ label: 'Select Line', icon: 'duct-run', action: () => this.setPicks(this.levelPicks({ key: one.key, ref: r }, 1)) });
    // (0.71.0, update B2) MODIFY tools on what is picked
    const tee = P.some((p) => p.ref.kind === 'tee');
    const wholes = this.pickedWholes();
    const mods = [];
    if (!tee) mods.push({ label: 'Move', icon: 'move-translate', key: 'MV', action: () => this.startMove2d() });
    if (wholes.lines.length || wholes.devices.length) mods.push({ label: 'Copy and Move', icon: 'copy', key: 'CO', action: () => this.startMove2d({ copy: true }) });
    if (!tee) mods.push({ label: 'Rotate', icon: 'move-rotate', key: 'RO', action: () => this.startRotate2d() });
    if (wholes.lines.length || wholes.devices.length) mods.push({ label: 'Mirror', icon: 'mirror', key: 'MM', action: () => this.startMirror2d() });
    if (one && (r.run || r.terminal || r.equipment)) mods.push({ label: 'Create Similar', icon: 'duct-run', key: 'CS', action: () => this.createSimilar() });
    mods.push(this.pickedPinned() ? { label: 'Unpin', icon: 'unpin', key: 'UP', action: () => this.pinPicked(false) } : { label: 'Pin', icon: 'pin', key: 'PN', action: () => this.pinPicked(true) });
    items.push({ sep: true }, ...mods);
    const fixes = [];
    // its type (an elbow, a transition, an offset, a tap, a tee)
    const piece = one && r.kind !== 'line' && !r.vav && !r.equipment ? this.pieceOf(r) : null;
    const ch = piece ? fittingChoices(job, piece, this.ws.std) : null;
    if (ch && ch.options.length > 1) {
      fixes.push({ label: 'Change Type', icon: 'duct-tee', submenu: () => ch.options.map((o) => ({ label: o.label, checked: o.type === ch.current, action: () => this.changeType(r, piece, ch, o.type) })) });
    }
    // at the spot clicked on a straight: split it, put a damper or another accessory in it
    const sr = hit?.ref?.run && hit.ref.kind === 'straight' ? hit.ref : null;
    const srun = sr ? job.runs.find((x) => x.id === sr.run) : null;
    if (srun && hit.p) {
      const size = srun.segs[sr.seg]?.size;
      const types = accessoryChoices(size);
      const damper = types.find((t) => VOLUME_DAMPERS.has(t)) || types[0] || defaultAccessory(size);
      fixes.push({ label: 'Split Here', icon: 'break', key: 'SL', action: () => this.splitHere(sr, hit.p) });
      fixes.push({ label: VOLUME_DAMPERS.has(damper) ? 'Add Volume Damper Here' : `Add ${accessoryLabel(damper)} Here`, icon: ACC_ICON[accessoryKind(damper)] || 'duct-damper', action: () => this.putAccessory(sr, hit.p, damper) });
      if (types.length > 1) fixes.push({ label: 'Add Accessory Here', icon: 'duct-damper', submenu: () => types.map((t) => ({ label: accessoryLabel(t), icon: ACC_ICON[accessoryKind(t)] || 'duct-damper', action: () => this.putAccessory(sr, hit.p, t) })) });
      // the line's end at this straight (the one nearer the click, a line of one straight): cap it, it meets the duct
      // that is there, it runs on to another sheet, a grille on it
      const n = srun.segs.length, a = srun.pts[0], b = srun.pts[srun.pts.length - 1];
      const ends = [sr.seg === 0 ? 'start' : null, sr.seg === n - 1 ? 'end' : null].filter(Boolean)
        .sort((x, y) => Math.hypot(...[0, 1].map((i) => (x === 'start' ? a : b)[i] - hit.p[i])) - Math.hypot(...[0, 1].map((i) => (y === 'start' ? a : b)[i] - hit.p[i])));
      const open = ends.find((w) => srun[w].k === 'open');
      if (open) fixes.push({ label: 'Cap End', icon: 'duct-cap', action: () => this.capEnd(srun.id, open) });
      const meets = ends.find((w) => EXTENDS.has(srun[w].k) && !srun[w].existing);
      if (meets) fixes.push({ label: 'Meets Existing Duct', icon: 'duct-straight', action: () => this.apply(`${srun.id} meets existing duct`, (j) => setEnd(j, { run: srun.id, which: meets }, 'existing'), { picks: () => this.picks }) });
      const onward = ends.find((w) => EXTENDS.has(srun[w].k) && !srun[w].sheet);
      if (onward) fixes.push({ label: 'Runs On to Another Sheet', icon: 'duct-straight', action: () => this.apply(`${srun.id} runs on to another sheet`, (j) => setEnd(j, { run: srun.id, which: onward }, 'sheet'), { picks: () => this.picks }) });
      const gend = ends.find((w) => EXTENDS.has(srun[w].k));
      if (gend) fixes.push({ label: 'Grille on End', icon: 'tk-grille', action: () => this.deviceOnEnd(srun.id, gend, at) });
    }
    // an end of a line (a cap, a tap): what it is
    if (run && r.which && r.kind !== 'tee') {
      const e = run[r.which];
      const kinds = Object.entries(END_WORDS).filter(([k]) => endKind(e) !== k);
      if (kinds.length) {
        fixes.push({ label: 'Change End', icon: 'duct-cap', submenu: () => kinds.map(([k, w]) => ({ label: END_MENU[k], icon: k === 'cap' ? 'duct-cap' : k === 'riser' ? 'duct-elbow-radius' : k === 'drop' ? 'duct-offset' : 'duct-straight', action: () => this.apply(`${w} on ${run.id}`, (j) => setEnd(j, { run: run.id, which: r.which }, k), { picks: () => [{ key: one.key, ref: { run: run.id, kind: 'line' } }] }) })) });
      }
    }
    if (run && r.kind === 'tee') fixes.push({ label: 'Make It a Tap', icon: 'duct-tap', action: () => this.makeTap(run.id, r.which) });
    if (run && r.kind === 'collar') fixes.push({ label: 'Make It a Tee', icon: 'duct-tee', action: () => this.makeTee(run.id, r.which) });
    if (r?.terminal) {
      const t = job.terminals.find((x) => x.tag === r.terminal);
      if (t?.feed?.noFlex) fixes.push({ label: 'Flex Back', icon: 'duct-flex', action: () => this.apply(`Flex back on ${t.tag}`, (j) => flexBack(j, t.tag), { picks: () => this.picks }) });
      if ((t?.feed?.path || []).length) fixes.push({ label: 'Take Runout Off', icon: 'delete', action: () => this.apply(`Take ${t.tag}'s runout off`, (j) => deletePieces(j, [{ terminal: t.tag, part: 'runout' }]), { picks: () => this.picks }) });
      // a sidewall grille or register on its duct's side: the other side
      const col = t ? job.collars.find((c) => c.grille === t.tag) : null;
      if (col?.mount === 'side') fixes.push({ label: 'Flip to Other Side', icon: 'move-rotate', action: () => this.apply(`${t.tag} to ${col.run}'s other side`, (j) => setCollarMount(j, t.tag, 'flip'), { picks: () => this.picks }) });
    }
    // an air device, a box or a unit turned on its spot
    if (one && ((r.terminal && r.part === 'device') || r.vav || r.equipment)) {
      fixes.push({ label: 'Rotate 90°', icon: 'move-rotate', action: () => this.turnPicked(90) });
      fixes.push({ label: 'Rotate 90° Clockwise', icon: 'move-rotate', action: () => this.turnPicked(-90) });
    }
    // (only when something picked is connected: as PROPERTIES, which shows it then)
    if (disconnectPicked(clone(job), P.map((p) => p.ref)).ok) fixes.push({ label: 'Disconnect', icon: 'unlink', action: () => this.disconnectPickedNow() });
    if (fixes.length) items.push({ sep: true }, ...fixes);
    // (0.70.0, update B1) duct drawn from it on the sheet: on from an open end, a branch off the straight where it was
    // clicked, flex to an air device; copy and paste
    const draws = [];
    const freeEnd = (rn, list, at) => list.filter((w) => w && EXTENDS.has(rn[w].k))
      .sort((x, y) => Math.hypot(...[0, 1].map((i) => (x === 'start' ? rn.pts[0] : rn.pts[rn.pts.length - 1])[i] - at[i])) - Math.hypot(...[0, 1].map((i) => (y === 'start' ? rn.pts[0] : rn.pts[rn.pts.length - 1])[i] - at[i])))[0] || null;
    const endHere = srun && hit.p ? freeEnd(srun, [sr.seg === 0 ? 'start' : null, sr.seg === srun.segs.length - 1 ? 'end' : null], hit.p)
      : run && r.which && r.kind !== 'tee' && EXTENDS.has(run[r.which].k) ? r.which : null;
    const endRun = srun && hit.p ? srun : run;
    if (endHere && endRun) {
      draws.push({ label: 'Draw Duct from Here', icon: 'duct-run', key: 'DT', action: () => this.startDuct({ from: { run: endRun.id, which: endHere } }) });
      draws.push({ label: 'Fill Between Two Ends', icon: 'duct-fill', key: 'F2E', action: () => this.startFill({ run: endRun.id, which: endHere }) });
    }
    if (srun && hit.p) draws.push({ label: 'Add Branch Here', icon: 'duct-tap', action: () => this.startBranchAt(sr, hit.p) });
    if (r?.terminal) {
      const t = job.terminals.find((x) => x.tag === r.terminal);
      draws.push({ label: 'Flex to a Duct', icon: 'duct-flex', key: 'FD', action: () => this.startFlex(r.terminal) });
      if (t && !t.wall) draws.push({ label: 'Put on Duct', icon: 'duct-tap', action: () => this.startOnDuct(t.tag) });
    }
    if (P.some((p) => p.ref.run)) draws.push({ label: 'Copy', icon: 'copy', key: 'Ctrl+C', action: () => this.copyPicked() });
    if (this.app.takeoffClip?.runs?.length) draws.push({ label: 'Paste', icon: 'paste', key: 'Ctrl+V', action: () => this.startPaste() });
    if (draws.length) items.push({ sep: true }, ...draws);
    items.push({ sep: true }, { label: 'Delete', icon: 'delete', key: 'Del', disabled: !!r && r.kind === 'joint', action: () => this.deletePicked() });
    return items;
  }

  // ================================================================== the right-click menu
  /** What the right-click menu offers for what is picked (the context menu): menu items, or []. */
  contextItems() {
    if (!this.ws.job) return [];
    // inside a tool (extend, add an accessory, draw duct...): finish it where it can be, or cancel it (as Esc)
    if (this.tool) {
      const t = this.tool;
      return [
        ...(t.key ? [{ label: 'OK', icon: 'check', action: () => { t.key({ key: 'Enter', preventDefault() {} }); } }] : []),
        { label: 'Cancel', icon: 'close', action: () => this.endTool() },
      ];
    }
    const P = this.picks;
    if (!P.length) return [
      { label: 'Duct', icon: 'duct-run', action: () => this.startDuct() },
      { label: 'Add Fitting', icon: 'duct-tee', action: () => this.startAddFitting() },
      { label: 'Flex', icon: 'duct-flex', action: () => this.startFlex() },
      { label: 'Air Device', icon: 'tk-grille', action: () => this.startPlaceDevice() },
      { label: 'Unit', icon: 'tk-rtu', action: () => this.startPlaceUnit() },
      { label: 'Fill Between Two Ends', icon: 'duct-fill', action: () => this.startFill() },
      ...(this.app.takeoffClip?.runs?.length ? [{ label: 'Paste', icon: 'paste', action: () => this.startPaste() }] : []),
    ];
    const r = P.length === 1 ? P[0].ref : null;
    const run = r?.run ? this.job.runs.find((x) => x.id === r.run) : null;
    // (what stays in line with its duct has no Rotate: as PROPERTIES; an air device turns about its own middle)
    const turns = !(P.length === 1 && ['transition', 'offset', 'accessory', 'joint'].includes(r?.kind));
    // (a tee stays where its ducts meet: no Move or Rotate)
    const hasTee = P.some((p) => p.ref.kind === 'tee');
    const items = hasTee ? [] : [
      { label: 'Move', icon: 'move-translate', action: () => this.startMove(false) },
      ...(turns ? [{ label: 'Rotate', icon: 'move-rotate', action: () => this.startMove(false, { turn: true }) }] : []),
    ];
    if (P.some((p) => p.ref.run)) items.push({ label: 'Copy', icon: 'copy', action: () => this.copyPicked() });
    if (P.every((p) => p.ref.kind === 'line')) items.push({ label: 'Copy and Move', icon: 'copy', action: () => this.startMove(true) });
    if (this.app.takeoffClip?.runs?.length) items.push({ label: 'Paste', icon: 'paste', action: () => this.startPaste() });
    // (only when something picked is connected: as PROPERTIES, which shows it then)
    if (disconnectPicked(clone(this.job), P.map((p) => p.ref)).ok) items.push({ label: 'Disconnect', icon: 'unlink', action: () => this.disconnectPickedNow() });
    items.push({ label: 'Delete', icon: 'delete', action: () => this.deletePicked() });
    const more = [];
    if (run && r.kind === 'tee') more.push({ label: 'Make It a Tap', icon: 'duct-tap', action: () => this.makeTap(run.id, r.which) });
    if (run && r.kind === 'collar') more.push({ label: 'Make It a Tee', icon: 'duct-tee', action: () => this.makeTee(run.id, r.which) });
    if (run && r.which && r.kind !== 'tee') {
      const e = run[r.which];
      if (EXTENDS.has(e.k)) more.push({ label: 'Extend from Here', icon: 'extend', action: () => this.startExtend(run.id, r.which) });
      if (EXTENDS.has(e.k)) more.push({ label: 'Fill Between Two Ends', icon: 'duct-fill', action: () => this.startFill({ run: run.id, which: r.which }) });
      for (const [k, w] of Object.entries(END_WORDS)) if (endKind(e) !== k) more.push({ label: END_MENU[k], icon: k === 'cap' ? 'duct-cap' : k === 'open' || k === 'ended' || k === 'existing' || k === 'tapex' || k === 'sheet' || k === 'louver' || k === 'alone' ? 'duct-straight' : k === 'riser' ? 'duct-elbow-radius' : 'duct-offset', action: () => this.apply(`${w} on ${run.id}`, (j) => setEnd(j, { run: run.id, which: r.which }, k), { picks: () => [{ key: P[0].key, ref: { run: run.id, kind: 'line' } }] }) });
    }
    if (run && (r.kind === 'straight' || r.kind === 'joint')) {
      const n = run.segs.length, open = [r.seg === 0 ? 'start' : null, r.seg === n - 1 ? 'end' : null].find((w) => w && run[w].k === 'open');
      if (open) more.push({ label: 'Cap End', icon: 'duct-cap', action: () => this.capEnd(run.id, open) });
      // (a renovation's new duct joining the duct that is there: no cap to make, no open end to fix - round 7)
      const meets = [r.seg === 0 ? 'start' : null, r.seg === n - 1 ? 'end' : null].find((w) => w && EXTENDS.has(run[w].k) && !run[w].existing);
      if (meets) more.push({ label: 'Meets Existing Duct', icon: 'duct-straight', action: () => this.apply(`${run.id} meets existing duct`, (j) => setEnd(j, { run: run.id, which: meets }, 'existing'), { picks: () => [{ key: P[0].key, ref: P[0].ref }] }) });
      const onward = [r.seg === 0 ? 'start' : null, r.seg === n - 1 ? 'end' : null].find((w) => w && EXTENDS.has(run[w].k) && !run[w].sheet);
      if (onward) more.push({ label: 'Runs On to Another Sheet', icon: 'duct-straight', action: () => this.apply(`${run.id} runs on to another sheet`, (j) => setEnd(j, { run: run.id, which: onward }, 'sheet'), { picks: () => [{ key: P[0].key, ref: P[0].ref }] }) });
      const gend = [r.seg === 0 ? 'start' : null, r.seg === n - 1 ? 'end' : null].find((w) => w && EXTENDS.has(run[w].k));
      if (gend) more.push({ label: 'Grille on End', icon: 'tk-grille', action: () => this.deviceOnEnd(run.id, gend) });
      more.push({ label: 'Add Accessory', icon: 'duct-damper', action: () => this.startPointTool('accessory') });
      more.push({ label: 'Add Fitting', icon: 'duct-tee', action: () => this.startAddFitting('branch') });
      more.push({ label: 'Split', icon: 'break', action: () => this.startPointTool('split') });
    }
    if (r?.terminal) {
      more.push({ label: 'Flex to a Duct', icon: 'duct-flex', action: () => this.startFlex(r.terminal) });
      const t = this.job.terminals.find((x) => x.tag === r.terminal);
      if (t && !t.wall) more.push({ label: 'Put on Duct', icon: 'duct-tap', action: () => this.startOnDuct(t.tag) });
      if (t?.feed?.noFlex) more.push({ label: 'Flex Back', icon: 'duct-flex', action: () => this.apply(`Flex back on ${t.tag}`, (j) => flexBack(j, t.tag), { picks: () => this.picks }) });
      if ((t?.feed?.path || []).length) more.push({ label: 'Take Runout Off', icon: 'delete', action: () => this.apply(`Take ${t.tag}'s runout off`, (j) => deletePieces(j, [{ terminal: t.tag, part: 'runout' }]), { picks: () => this.picks }) });
    }
    return [...items, ...(more.length ? [{ sep: true }, ...more] : []), { sep: true }, { label: 'Properties', icon: 'gear', action: () => { this.propsClosed = false; this.renderProps(); } }];
  }

  // ================================================================== heights
  /** HEIGHTS: the ceiling and the structure, and JDcad works the heights out again. */
  heightsDialog() {
    const ws = this.ws;
    if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    const R = heightRules(ws.job, ws.std);
    const L = ws.fmt.long;
    const field = (v) => h('input', { class: 'inp', value: L(v), spellcheck: 'false' });
    const exposed0 = !!ws.job.heights?.exposed;
    const fC = field(exposed0 ? (ws.job.heights?.ceiling ?? 108) : R.ceiling), fS = field(R.structure);
    const keep = h('input', { type: 'checkbox' });
    keep.checked = true;
    // (round 7) a space with no ceiling - a plant room, a garage, a pump station: the duct is in sight, nothing hangs
    // below a ceiling (registers sit on the duct)
    const none = h('input', { type: 'checkbox' });
    none.checked = exposed0;
    fC.disabled = exposed0;
    none.addEventListener('change', () => { fC.disabled = none.checked; });
    const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
    const hand = ws.job.runs.filter((r) => r.fixedZ).length;
    // (0.105.0) the rooms taken from the building have ceilings of their own: the one most of them have is offered for the job's
    const bc = buildingCeiling(ws.job);
    // a check box row like Keep: checked puts the building's height in Ceiling, unchecked gives back what was typed
    const useBc = bc ? h('input', { type: 'checkbox' }) : null;
    let typed = fC.value;
    if (bc) {
      // ticked from the start when Ceiling already holds the building's ceiling
      useBc.checked = !exposed0 && Math.abs((R.ceiling ?? NaN) - bc.ceiling) < 0.01;
      useBc.addEventListener('change', () => {
        if (useBc.checked) { typed = fC.value; fC.value = L(bc.ceiling); none.checked = false; fC.disabled = false; fC.classList.remove('bad'); } else fC.value = typed;
      });
      fC.addEventListener('input', () => { if (useBc.checked) useBc.checked = false; });
      // No ceiling and Building exclude each other (the family's way): the Ceiling field gets back what was typed
      none.addEventListener('change', () => { if (none.checked && useBc.checked) { useBc.checked = false; fC.value = typed; } });
    }
    const dlg = modal({
      title: 'HEIGHTS', width: 420,
      body: h('div', { class: 'tk-dlg' },
        row('Ceiling', fC, 'The ceiling above the floor'),
        bc ? row('Building', h('label', { class: 'chk' }, useBc, h('span', null, `the building's ceiling, ${L(bc.ceiling)} (in ${bc.n === bc.of ? (bc.of === 1 ? 'its room' : `all ${bc.of} rooms`) : `${bc.n} of ${bc.of} rooms`})`)), 'The ceiling most of the building\'s rooms have: Work Out Heights then uses it for the lines') : null,
        row('No ceiling', h('label', { class: 'chk' }, none, h('span', null, 'the duct is in sight')), 'A space with no ceiling (a plant room, a garage, a pump station): no duct hangs below a ceiling, registers sit on their duct'),
        row('Structure', fS, 'The bottom of the structure (joists, beams) above the floor'),
        row('Keep', h('label', { class: 'chk' }, keep, h('span', null, `the heights set by hand${hand ? ` (${hand} line${hand === 1 ? '' : 's'})` : ''}`)), 'Lines whose heights were set by hand stay where they are'),
        h('div', { class: 'sl-hint' }, `${bc ? 'The heights are worked out with the one Ceiling number; the ceiling check goes by each room\'s own ceiling. ' : ''}Each duct line runs tight under the structure (${ws.fmt.short(R.gapS)} under it). Where two lines cross, the smaller drops under the bigger with a pair of offsets (${ws.fmt.short(R.between)} between them), never into the ceiling (${ws.fmt.short(R.gapC)} over it). Branches tap at their main's height. Takeoff Standards sets the room kept and the offsets' slope.`)),
      buttons: [
        { label: 'Work Out Heights', primary: true, action: () => {
          let c, s;
          try { c = none.checked ? null : this.len(fC.value); fC.classList.remove('bad'); } catch (e) { fC.classList.add('bad'); toast(e.message, 'error'); return false; }
          try { s = this.len(fS.value); fS.classList.remove('bad'); } catch (e) { fS.classList.add('bad'); toast(e.message, 'error'); return false; }
          if (c != null && !(s > c + 6)) { fS.classList.add('bad'); toast('The structure has to be over the ceiling', 'error'); return false; }
          const res = this.solveAll('Heights', { ceiling: c, structure: s, keep: keep.checked, exposed: none.checked });
          return res !== null;
        } },
        { label: 'Cancel' },
      ],
    });
    // Enter works them out (as the Slider Range dialog's OK); the ceiling is ready to type over
    for (const f of [fC, fS]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg?.el?.querySelector('.modal-foot .btn.primary')?.click(); } });
    setTimeout(() => { fC.focus(); fC.select(); });
  }

  /**
   * (round 8) The job's duct liner: its thickness and whether the drawings' sizes are clear inside - a lined duct's sheet
   * metal then bigger by its liner on every side. The job's spec (the drawings' notes say it when AlmostTakeoff reads
   * them), else the shop's Takeoff Standards; a lined line can still have a liner of its own (PROPERTIES > Liner).
   */
  linerDialog() {
    const ws = this.ws;
    if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    const sp = ws.job.spec || {};
    const shop = jobLiner({}, ws.std);
    const sel = (opts, v) => { const s = h('select', { class: 'inp' }, opts.map(([k, t]) => h('option', { value: k }, t))); s.value = v; return s; };
    const fT = sel([['', `The shop's standard (${linerText(shop.t)})`], ...LINER_SIZES.map((t) => [String(t), linerText(t)]), ...(sp.linerIn > 0 && !LINER_SIZES.includes(sp.linerIn) ? [[String(sp.linerIn), linerText(sp.linerIn)]] : [])], sp.linerIn > 0 ? String(sp.linerIn) : '');
    const fC = sel([['', `The shop's standard (${shop.clear ? 'clear inside' : 'sheet metal size'})`], ['clear', 'Clear inside: lined duct grows'], ['metal', 'Sheet metal size, as drawn']], typeof sp.clearInside === 'boolean' ? (sp.clearInside ? 'clear' : 'metal') : '');
    const fF = sel([['', 'Faced (the usual)'], ['sprayed', 'Spray-coated: rougher']], sp.linerFace === 'sprayed' ? 'sprayed' : '');
    const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
    const lined = ws.job.runs.filter((r) => r.segs.some((x) => x.wall === 'lined')).map((r) => r.id);
    const said = sp.said?.length ? `The drawings' notes: ${sp.said.map((t) => `"${t}"`).join(' ')}` : 'The drawings\' notes AlmostTakeoff read say nothing of the liner or the sizes: the shop\'s Takeoff Standards decide until you set them here.';
    const dlg = modal({
      title: 'DUCT LINER', width: 440,
      body: h('div', { class: 'tk-dlg' },
        row('Liner', fT, 'How thick a lined duct\'s liner is when its line says none (PROPERTIES > Liner gives a line its own)'),
        row('Duct sizes', fC, 'Clear inside: the drawings give the air\'s size, and a lined duct\'s sheet metal is bigger by its liner on every side'),
        row('Liner face', fF, 'What the air runs over inside the liner: Pressure Drop takes its roughness from it (Preferences > Takeoff Standards > Duct liner)'),
        h('div', { class: 'sl-hint' }, said),
        h('div', { class: 'sl-hint' }, `With sizes clear inside, a lined duct's sheet metal is its size plus its liner on every side: 24x12 with a 1" liner is made 26x14 - in the 3D, the takeoff list and what AlmostCAM gets. ${lined.length ? `Lined now: ${lined.slice(0, 8).join(', ')}${lined.length > 8 ? ` and ${lined.length - 8} more` : ''}.` : 'No line is lined yet: PROPERTIES > Wall > Lined makes one.'}`)),
      buttons: [
        { label: 'OK', primary: true, action: () => {
          const t = fT.value ? +fT.value : null;
          const clear = fC.value === 'clear' ? true : fC.value === 'metal' ? false : null;
          const face = fF.value === 'sprayed' ? 'sprayed' : null;
          if (t === (sp.linerIn > 0 ? sp.linerIn : null) && clear === (typeof sp.clearInside === 'boolean' ? sp.clearInside : null) && face === (sp.linerFace === 'sprayed' ? 'sprayed' : null)) return true;
          return !!this.apply(`Duct liner ${t ? linerText(t) : 'the shop\'s'}${clear === null ? '' : clear ? ', sizes clear inside' : ', sizes sheet metal'}${face ? ', spray-coated' : ''}`, (j) => setSpec(j, { linerIn: t, clearInside: clear, linerFace: face }));
        } },
        { label: 'Cancel' },
      ],
    });
    void dlg;
  }

  /** Work every height out again (keep: what was set by hand stays). -> the report, or null. */
  solveAll(label, { ceiling = null, structure = null, keep = true, exposed = undefined } = {}) {
    const ws = this.ws;
    let report = null;
    const res = this.apply(label, (job) => {
      if (ceiling != null) job.heights.ceiling = ceiling;
      // (round 7) no ceiling: the duct is in sight
      if (exposed === true) job.heights.exposed = true; else if (exposed === false) delete job.heights.exposed;
      if (structure != null) job.heights.structure = structure;
      if (!keep) for (const r of job.runs) { delete r.fixedZ; r.zAuto = true; }
      for (const r of job.runs) if (!r.fixedZ) r.zAuto = true;
      for (const v of job.vavs) if (!keep) delete v.fixedZ;
      report = solveHeights(job, { standards: ws.std }).report;
      return { ok: true, made: [] };
    });
    if (!res) return null;
    const drops = report.drops, stuck = report.stuck.length;
    toast(`Heights worked out: ${drops} drop${drops === 1 ? '' : 's'} under bigger lines${stuck ? `; ${stuck} crossing${stuck === 1 ? '' : 's'} with no room under or over (CHECK shows ${stuck === 1 ? 'it' : 'them'})` : ''}`, stuck ? 'warn' : 'ok', 5000);
    return report;
  }
}

/** (0.105.0) The ceiling most of the takeoff's rooms from the building have: { ceiling (inches), n (rooms with it), of (rooms with a ceiling) } or null. */
export function buildingCeiling(job) {
  const have = (job?.rooms || []).filter((r) => r.ceiling > 0);
  if (!have.length) return null;
  const by = new Map();
  for (const r of have) { const k = Math.round(r.ceiling * 16) / 16; by.set(k, (by.get(k) || 0) + 1); }
  const [ceiling, n] = [...by].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  return { ceiling, n, of: have.length };
}

/** Where a piece is: a fitting's spot, a straight's middle. */
function anchorOf(p) {
  if (!p) return null;
  if (p.at) return p.at;
  if (p.a && p.b) return p.a.map((v, i) => (v + p.b[i]) / 2);
  return null;
}



Object.assign(TakeoffModify.prototype, connectorMethods, placeMethods, dragMethods, sheetToolMethods);

// (0.69.0) On a shop drawing's sheet (DRAWING hosts the picks: drawings/ductsheet.js) a tool that needs this 3D view
// opens TAKEOFF with what is picked and starts there; Split and Add Accessory are clicked on the sheet itself.
// (0.70.0, update B1) the tools that draw and place duct run on the sheet's duct plan itself (drawings/ducthost.js): what
// they point at, draw and preview is the sheet's, the edit the same; Move and Rotate still open TAKEOFF (B2 brings them).
const ON_SHEET = new Set(['startExtend', 'startExtendTool', 'startFlex', 'startOnDuct', 'startDuct', 'startAddFitting', 'startPaste', 'startPlaceDevice', 'startPlaceUnit', 'startDraw', 'startPointTool', 'startFill',
  // (0.71.0, update B2) MODIFY tools on the plan (sheettools.js)
  'startMove2d', 'startRotate2d', 'startMirror2d', 'startAlign2d', 'startOffset2d', 'startArray2d', 'startTrimCorner', 'startTrimToDuct', 'startPieceDrag']);
for (const name of ['startMove', ...ON_SHEET]) {
  const f = TakeoffModify.prototype[name];
  if (typeof f !== 'function') continue;
  TakeoffModify.prototype[name] = function onSheetOrHere(...args) {
    const sheet = this.onSheet;
    if (!sheet) return f.apply(this, args);
    if (name === 'startPointTool' && sheet.ductPointTool(args[0]) !== false) return undefined;
    // (0.71.0) Move, Copy and Move, Rotate (PROPERTIES' buttons, M, R) on the sheet: its own, from a point to a point
    if (name === 'startMove') return args[1]?.turn ? this.startRotate2d() : this.startMove2d({ copy: !!args[0] });
    if (ON_SHEET.has(name)) {
      // (a sheet with no duct plan: said, nothing starts)
      if (!sheet.hostReady()) return undefined;
      const r = f.apply(this, args);
      sheet.hostStart();
      return r;
    }
    sheet.inTakeoff(() => f.apply(this, args), name, args);
    return undefined;
  };
}
