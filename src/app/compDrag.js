// Component Drag (0.11): grab a component's part in the canvas and drag it — the component (and what rides on
// it) moves in the plane facing you through the point grabbed. The new position is not in the timeline
// yet: the POSITION group (Capture Position / Revert) shows at the end of the toolbar while one is waiting.
// Nothing is ever lost silently: starting a command, saving or changing the model first captures what is
// waiting; Ctrl+Z puts it back. A grounded component (or one with a grounded component in it) does not drag, nor does a
// part at the top level. Installed onto App.prototype like actions.js.
import * as THREE from 'three';
import { App } from './App.js';
import { toast } from '../ui/dom.js';
import { uid } from '../core/events.js';

const P = App.prototype;

/** The component a drag starting on this body moves (null: none moves). */
P.dragCompFor = function (bodyId) {
  if (this.mode !== 'model' || this.workspace !== 'design') return null;
  const c = this.topCompOf(bodyId);
  // a component a joint holds (#87) moves only the way the joint lets it: a joint with a motion drags along it
  // (axisDrag.js, tried first), a rigid one keeps it where it is
  if (!c || this.groundedIn([c]) || this.jointHolding?.(c)) return null;
  // a part shown pulled apart in the exploded view is not where it sits: it does not drag
  const ex = this.vp.explode;
  if (ex?.t > 0 && this.dragBodiesOf(c).some((id) => { const o = ex.offsets?.[id]; return !!o && (o[0] || o[1] || o[2]); })) return null;
  return c;
};

/**
 * The bodies a component's drag carries: its own, the ones inside it, the components jointed onto it (#87) and what
 * rides on them (anchors).
 */
P.dragBodiesOf = function (c) {
  const seen = new Set([...(this.ridingCompsOf?.(c) || [c])].flatMap((x) => this.compBodies(x)));
  const list = this.bodyList || [];
  let grew = true;
  while (grew) { grew = false; for (const b of list) if (!seen.has(b.id) && b.anchor && seen.has(b.anchor)) { seen.add(b.id); grew = true; } }
  return [...seen];
};

/** Positions waiting to be captured: Map component id -> [dx, dy, dz] (inches, from where it sits in the model). */
P.pendingPositions = function () { return this.pendingPos || (this.pendingPos = new Map()); };

/** Show every waiting position on its bodies. */
P.showPendingPositions = function (extra = null) {
  const m = new Map();
  const add = (c, d) => { for (const id of this.dragBodiesOf(c)) { const o = m.get(id) || [0, 0, 0]; m.set(id, [o[0] + d[0], o[1] + d[1], o[2] + d[2]]); } };
  for (const [c, d] of this.pendingPositions()) if (!extra || extra.comp !== c) add(c, d);
  if (extra) add(extra.comp, extra.d);
  this.vp.setPosOffsets(m);
};

P.startCompDrag = function (c, pr) {
  const prev = this.pendingPositions().get(c) || [0, 0, 0];
  const p0 = pr.onBody.p;
  // the point grabbed, where it shows now (a position waiting already moved it)
  const q0 = new THREE.Vector3(p0[0] + prev[0], p0[1] + prev[1], p0[2] + prev[2]);
  this.cdrag = { comp: c, prev, q0, d: prev.slice() };
  // (0.114.0) with contact sets on, the drag stops where its parts touch another member of their set (contactDrag.js)
  if (this.dragContact?.guards(c)) { this.cdrag.contact = true; this.dragContact.begin(this.cdrag); }
  this.vp.setHover(null);
  this.hover = null;
  this.updateHint(`Dragging ${this.compLabel(c)}`);
};

P.moveCompDrag = function (pr) {
  const cd = this.cdrag;
  if (!cd) return;
  const q = this.vp.planePoint(pr.x, pr.y, cd.q0);
  const d = [cd.prev[0] + q.x - cd.q0.x, cd.prev[1] + q.y - cd.q0.y, cd.prev[2] + q.z - cd.q0.z];
  if (cd.contact) { this.dragContact.request(cd, d); return; } // shown once the contact sets allow it
  cd.d = d;
  this.showPendingPositions({ comp: cd.comp, d: cd.d });
};

P.endCompDrag = function () {
  const cd = this.cdrag;
  this.cdrag = null;
  // (0.114.0) a drag the contact sets guard ends where the last place asked was allowed to go
  if (cd?.contact && this.dragContact?.busy) return this.dragContact.busy.then(() => this.finishCompDrag(cd));
  return this.finishCompDrag(cd);
};

P.finishCompDrag = function (cd) {
  if (cd) {
    const moved = Math.hypot(...cd.d) > 1e-9;
    const pend = this.pendingPositions();
    if (moved) pend.set(cd.comp, cd.d); else pend.delete(cd.comp);
    this.showPendingPositions();
    this.renderToolbar();   // the POSITION group comes and goes with what is waiting
    this.emit('pendingPosition', pend);
  }
  this.updateHint();
};

/** A length typed into a captured position's field: the shop's fractions when exact, else decimals. */
P.posText = function (v) {
  const t = this.fmtLen(v);
  try { if (Math.abs(this.doc.evalExpr(t, 'length') - v) < 1e-7) return t; } catch { /* decimals */ }
  return `${+v.toFixed(6)} in`;
};

/**
 * Capture Position: every waiting position becomes a Move step in the timeline (Move Object = Components, Translate,
 * the X / Y / Z it was dragged), one undo step in all.
 */
P.capturePositions = async function () {
  const pend = this.pendingPositions();
  if (!pend.size || this._capturing) return;
  const list = [...pend].filter(([c, d]) => this.compById(c) && Math.hypot(...d) > 1e-9);
  this._capturing = true;
  try {
    if (list.length) {
      // the waiting offsets leave as the captured bodies come back from the kernel (no part shown moved twice)
      this._posCapture = true;
      await this.commit('Capture Position', (doc) => {
        for (const [c, d] of list) {
          const id = uid('move');
          const f = { id, type: 'move', name: doc.nextName('Position'), moveType: 'translate', bodies: [], comps: [c], copy: false };
          f.dxParam = doc.newParam(this.posText(d[0]), 'length', id, 'Move X');
          f.dyParam = doc.newParam(this.posText(d[1]), 'length', id, 'Move Y');
          f.dzParam = doc.newParam(this.posText(d[2]), 'length', id, 'Move Z');
          doc.addFeature(f);
        }
      }, this.doc.marker);
    }
  } finally {
    this._capturing = false;
    this._posCapture = false;
    pend.clear();
    this.vp.setPosOffsets(null);
    this.renderToolbar();
    this.updateHint();
    this.emit('pendingPosition', pend);
  }
};

/** Revert: the dragged components go back where they sit in the model. */
P.revertPositions = function () {
  const pend = this.pendingPositions();
  if (!pend.size) return false;
  pend.clear();
  this.vp.setPosOffsets(null);
  this.renderToolbar();
  this.updateHint();
  this.emit('pendingPosition', pend);
  return true;
};

/** Before anything that changes the model (a command, a save): what is waiting is captured first. */
P.captureBeforeChange = async function () {
  if (this.pendingPos?.size && !this._capturing) {
    await this.capturePositions();
    toast('Captured the dragged position first', 'info', 2500);
  }
};

/** A document opened or started: positions waiting on the old one are dropped. */
P.dropPendingPositions = function () {
  const had = !!this.pendingPos?.size;
  if (this.pendingPos) this.pendingPos.clear();
  this.cdrag = null;
  this.vp.setPosOffsets(null);
  if (had) this.renderToolbar();   // the POSITION group goes with what waited
  this.updateHint();
};

export const POSITION_COMMANDS = [
  { id: 'position.capture', label: 'Capture Position', icon: 'pos-capture', context: 'model', noRepeat: true, keepActive: true,
    enabled: (app) => !!app.pendingPos?.size,
    tip: 'Keep where the dragged components are: a Move step in the timeline.', run: (app) => app.capturePositions() },
  { id: 'position.revert', label: 'Revert', icon: 'pos-revert', context: 'model', noRepeat: true, keepActive: true,
    enabled: (app) => !!app.pendingPos?.size,
    tip: 'Put the dragged components back where they were.', run: (app) => app.revertPositions() },
];
