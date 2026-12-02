// MODIFY tools for duct on a plan (0.71.0, update B2 of the round "fix it on the sheet": stretch and move duct):
// Move (MV) and Copy (CO) from a point to a point, Rotate (RO) about a center, Mirror about a picked line (MM) or a drawn
// one (DM), Align (AL) to a wall, a grid line or a duct, Offset (OF), Array (AR), Trim/Extend to Corner (TR), Trim/Extend
// to a duct (one or several onto the same duct), Create Similar (CS), Pin (PN) and Unpin (UP), the arrow keys' nudge.
// TakeoffModify's methods, written on its tool protocol (move / click / key / end) and its surface (planAt, hitAt,
// connectorAt, drawLine, drawMark, the takeoff's showJob), so they run on a shop drawing's duct plan through its host
// (drawings/ducthost.js) as TAKEOFF's other tools do. The edits are edit.js's and sheetedit.js's, each one undo step
// through apply (checked, heights worked out; what is pinned stays put: apply refuses an edit that would move it).
import { toast } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { move, rotate, copyLines, shiftStraight } from './edit.js';
import { mirrorLines, mirrorPoint, trimToCorner, extendToDuct, alignShift, arrayOffsets, arrayLines, arrayDevices, setPinned } from './sheetedit.js';
import { typedLength } from './place.js';
import { sizeText } from './job.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const STEP = 1 / 16;                 // where a point lands, as a drag's (Shift: free)
const ANG = 15;                      // the steps a way turns in (Shift: free)
const fmtDeg = (d) => `${Math.round(d * 10) / 10}°`;

/** The pieces of a reference's run that place it: its points in plan. */
function refPoints(job, ref) {
  if (ref.terminal) { const t = job.terminals.find((x) => x.tag === ref.terminal); return t?.xy ? [t.xy] : []; }
  if (ref.vav) { const v = job.vavs.find((x) => x.tag === ref.vav); return v?.xy ? [v.xy] : []; }
  if (ref.equipment) { const e = job.equipment.find((x) => x.tag === ref.equipment); return e?.xy ? [e.xy] : []; }
  const r = job.runs.find((x) => x.id === ref.run);
  if (!r) return [];
  if (ref.kind === 'line') return r.pts;
  if ((ref.kind === 'straight' || ref.kind === 'joint') && r.pts[ref.seg + 1]) return [r.pts[ref.seg], r.pts[ref.seg + 1]];
  if (ref.kind === 'elbow' && r.pts[ref.vtx]) return [r.pts[ref.vtx]];
  if (ref.which) return [ref.which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1]];
  return r.pts;
}

export const sheetToolMethods = {
  /** The middle of what is picked, in plan (the box round their points). */
  picksCenter() {
    const pts = this.picks.flatMap((p) => refPoints(this.job, p.ref));
    if (!pts.length) return null;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  },

  /** The duct lines and the air devices picked: { lines: [run id], devices: [tag] } (a piece of a line: its line). */
  pickedWholes() {
    return {
      lines: [...new Set(this.picks.map((p) => p.ref.run).filter(Boolean))],
      devices: [...new Set(this.picks.map((p) => p.ref.terminal).filter(Boolean))],
    };
  },

  /** A point clicked: an end of a duct within reach is the point; else the plan point. { p, word } */
  pointAt(info, conns = null) {
    const c = this.connectorAt(info.x, info.y, conns || (this._ptConns ||= this.connectorList()), { px: 12 });
    if (c) return { p: [c.at[0], c.at[1]], word: c.kind === 'end' ? `${c.run}'s ${c.which}` : c.terminal || c.vav || c.unit || 'a connector' };
    const q = this.planAt(info.x, info.y, 0);
    return q ? { p: q, word: '' } : null;
  },

  /** From a to the pointer's point: on 15° steps and 1/16" unless Shift (or a duct's end under the pointer). */
  pointFrom(a, info) {
    const at = this.pointAt(info);
    if (!at) return null;
    if (at.word || info.e?.shiftKey) return at.p;
    const v = sub(at.p, a);
    const L = len(v);
    if (L < 1e-9) return at.p;
    const step = (ANG * Math.PI) / 180;
    const ang = Math.round(Math.atan2(v[1], v[0]) / step) * step;
    const L2 = Math.round(L / STEP) * STEP;
    return [a[0] + Math.cos(ang) * L2, a[1] + Math.sin(ang) * L2];
  },

  /**
   * A line under the pointer to mirror about or align to, plan inches { a, b, word }: a duct's straight - its center line,
   * or (walls) the nearer of its two walls or its center line -, else a line of the sheet's background (walls, grids).
   */
  lineAt(info, { walls = false, skip = null } = {}) {
    const hit = this.hitAt(info.x, info.y, skip ? { skip } : {});
    if (hit?.ref?.run && (hit.ref.kind === 'straight' || hit.ref.kind === 'joint')) {
      const r = this.job.runs.find((x) => x.id === hit.ref.run);
      const a = r?.pts[hit.ref.seg], b = r?.pts[hit.ref.seg + 1];
      if (a && b) {
        const base = { a: [a[0], a[1]], b: [b[0], b[1]], word: `${r.id}'s center line`, ref: { run: r.id, kind: 'straight', seg: hit.ref.seg } };
        if (!walls) return base;
        const u = sub(b, a), L = len(u);
        const n = [-u[1] / L, u[0] / L];
        const w = r.segs[hit.ref.seg]?.size?.w || 0;
        const off = (hit.point[0] - a[0]) * n[0] + (hit.point[1] - a[1]) * n[1];
        // the third of the duct the pointer is in: a wall, or the center line
        if (w > 0 && Math.abs(off) > w / 6) {
          const s = Math.sign(off) * w / 2;
          return { ...base, a: [a[0] + n[0] * s, a[1] + n[1] * s], b: [b[0] + n[0] * s, b[1] + n[1] * s], word: `${r.id}'s wall` };
        }
        return base;
      }
    }
    const bl = this.onSheet?.sheetBackLineAt?.(info.x, info.y);
    return bl ? { ...bl, word: 'the background\'s line' } : null;
  },

  /** A picked thing to act on, said when there is none. */
  needPicks(what) {
    // (0.91.0) a hanger is not moved, turned, copied or pinned: it moves along its duct (PROPERTIES > Along the line)
    if (this.picks.some((p) => p.ref?.hanger)) { toast(`A hanger is not something to ${what}: it moves along its duct (PROPERTIES > Along the line)`, 'info', 3000); return false; }
    if (this.picks.length) return true;
    toast(`Pick what to ${what} first`, 'info', 2500);
    return false;
  },

  // ================================================================== MOVE, COPY
  /**
   * Move (MV) or Copy (CO) what is picked from a point to a point: click where it moves from, then where to (a duct's end
   * under the pointer is the point; 15° steps and 1/16", Shift: free), or type how far after the first click. Copy keeps
   * going: each click is another copy, Enter or Esc ends it. Copy takes duct lines (a piece: its whole line) and air devices.
   */
  startMove2d({ copy = false } = {}) {
    const ws = this.ws, job = this.job;
    if (!job || !this.needPicks(copy ? 'copy' : 'move')) return;
    const refs = this.picks.map((p) => p.ref);
    const keep = this.picks.slice();
    if (!copy && refs.some((r) => r.kind === 'tee')) { toast('A tee stays where its ducts meet: move a duct on it (or Make It a Tap)', 'info', 3500); return; }
    const W = this.pickedWholes();
    if (copy && !W.lines.length && !W.devices.length) { toast('Copy takes duct lines and air devices: pick a duct or an air device', 'info', 3500); return; }
    this.endTool();
    this._ptConns = null;
    const word = copy ? 'Copy' : 'Move';
    const tool = { kind: copy ? 'copy2d' : 'move2d' };
    let base = null, cur = null, frame = 0, copies = 0;
    const job0 = clone(job);
    const edit = (j, d) => {
      if (!copy) return move(j, refs, [d[0], d[1], 0]);
      const made = [];
      if (W.lines.length) { const r = copyLines(j, W.lines, [d[0], d[1], 0]); if (!r.ok) return r; made.push(...r.made); }
      if (W.devices.length) { const r = arrayDevices(j, W.devices, [d]); if (!r.ok) return r; }
      return { ok: true, made, gone: [] };
    };
    const preview = () => {
      frame = 0;
      if (!base || !cur) { ws.showJob(null); return; }
      const j = clone(copy ? ws.job : job0);
      const res = edit(j, sub(cur, base));
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    const show = () => {
      this.clearDraw();
      if (base) this.drawMark(base);
      if (base && cur) this.drawLine([base, cur], { marks: false });
      if (!frame) frame = requestAnimationFrame(preview);
    };
    const put = (q) => {
      const d = sub(q, base);
      if (len(d) < STEP / 2) { toast(`Click away from the first point to ${copy ? 'copy' : 'move'} it`, 'info', 2000); return; }
      const label = `${word} ${this.picks.length === 1 ? this.nameOf(this.picks[0]) : `${this.picks.length} pieces`} ${ws.fmt.long(len(d))}`;
      if (!copy) {
        this.endTool();
        this.apply(label, (j) => edit(j, d));
        return;
      }
      // a copy each click: what is picked stays the original's
      const res = this.apply(label, (j) => edit(j, d), { picks: () => keep });
      if (res) copies += 1;
      this.tool = tool;
      cur = null;
      show();
      this.app.updateHint(`${copies} cop${copies === 1 ? 'y' : 'ies'} made: click where the next one goes (or type how far), Enter or Esc ends`);
    };
    const typed = typedLength(this, {
      last: () => base,
      toward: () => (cur ? sub(cur, base) : null),
      push: (q) => put(q),
    });
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      if (!base) {
        const at = this.pointAt(info);
        this.clearDraw();
        if (at) this.drawMark(at.p);
        this.app.updateHint(`${word}: click the point to ${copy ? 'copy' : 'move'} from${at?.word ? ` (${at.word})` : ''}; Esc stops`);
        return;
      }
      cur = this.pointFrom(base, info);
      show();
      if (cur) this.app.updateHint(`${ws.fmt.long(len(sub(cur, base)))} — click puts ${copy ? 'a copy' : 'it'} there, or type how far (Shift: off the 15° and 1/16" steps); Esc stops`);
      typed.say();
    };
    tool.click = (info) => {
      if (!base) { const at = this.pointAt(info); if (!at) return; base = at.p; cur = null; show(); return; }
      const q = this.pointFrom(base, info);
      if (q) put(q);
    };
    tool.key = (e) => {
      if (base && typed.key(e)) return true;
      if (e.key === 'Enter' && copy) { this.endTool(); return true; }
      return false;
    };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); this._ptConns = null; };
    this.tool = tool;
    tool.hintText = `${word}: click the point to ${copy ? 'copy' : 'move'} from (a duct's end, a corner), then where to; Esc stops`;
    this.app.updateHint(tool.hintText);
  },

  // ================================================================== ROTATE
  /**
   * Rotate (RO) what is picked about its middle (Space puts the center where the pointer is): click where the angle
   * starts, then where it ends (15° steps, Shift: free), or type the angle (counter-clockwise; a minus turns it clockwise).
   */
  startRotate2d() {
    const ws = this.ws, job = this.job;
    if (!job || !this.needPicks('turn')) return;
    const refs = this.picks.map((p) => p.ref);
    if (refs.some((r) => r.kind === 'tee')) { toast('A tee stays where its ducts meet: turn a duct on it (or Make It a Tap)', 'info', 3500); return; }
    this.endTool();
    const tool = { kind: 'rotate2d' };
    let center = this.picksCenter(), a0 = null, deg = 0, frame = 0, last = null, text = '';
    const job0 = clone(job);
    const preview = () => {
      frame = 0;
      if (!center || Math.abs(deg) < 1e-9) { ws.showJob(null); return; }
      const j = clone(job0);
      const res = rotate(j, refs, deg, center);
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    const show = () => {
      this.clearDraw();
      if (center) this.drawMark(center);
      if (center && a0 != null) {
        const R = Math.max(24, last ? len(sub(last, center)) : 24);
        const ray = (t) => [center[0] + Math.cos(t) * R, center[1] + Math.sin(t) * R];
        this.drawLine([center, ray(a0)], { marks: false });
        this.drawLine([center, ray(a0 + (deg * Math.PI) / 180)], { marks: false });
      }
      if (!frame) frame = requestAnimationFrame(preview);
    };
    const angleAt = (info) => {
      const q = this.planAt(info.x, info.y, 0);
      if (!q || !center) return null;
      last = q;
      return Math.atan2(q[1] - center[1], q[0] - center[0]);
    };
    const turnTo = (t) => {
      let d = ((t - a0) * 180) / Math.PI;
      while (d > 180) d -= 360;
      while (d <= -180) d += 360;
      return d;
    };
    const put = (d) => {
      if (Math.abs(d) < 1e-6) { toast('Say how far to turn it', 'info', 2000); return; }
      const c = center;
      this.endTool();
      this.apply(`Rotate ${this.picks.length === 1 ? this.nameOf(this.picks[0]) : `${this.picks.length} pieces`} ${fmtDeg(d)}`, (j) => rotate(j, refs, d, c));
    };
    const say = () => this.app.updateHint(text
      ? `Angle: ${text}°  — Enter turns it (counter-clockwise; a minus: clockwise) · Backspace takes a key back · Esc stops`
      : a0 == null ? 'Rotate: click where the angle starts (Space puts the center where the pointer is), or type the angle; Esc stops'
        : `${fmtDeg(deg)} — click where it ends (15° steps; Shift: any angle), or type the angle; Esc stops`);
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      const t = angleAt(info);
      if (t != null && a0 != null) {
        deg = turnTo(t);
        if (!info.e?.shiftKey) deg = Math.round(deg / ANG) * ANG;
      }
      show();
      say();
    };
    tool.click = (info) => {
      const t = angleAt(info);
      if (t == null) return;
      if (a0 == null) { a0 = t; deg = 0; show(); say(); return; }
      put(deg);
    };
    tool.key = (e) => {
      const k = e.key;
      if (k === ' ' && !text) {
        // the center where the pointer is
        if (last) { center = last.slice(); a0 = null; deg = 0; show(); say(); }
        return true;
      }
      if (/^[0-9.-]$/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey) { text += k; say(); return true; }
      if (k === 'Backspace' && text) { text = text.slice(0, -1); say(); return true; }
      if (k === 'Enter' && text) {
        const d = Number(text);
        text = '';
        if (!Number.isFinite(d)) { toast('Type an angle in degrees: 90, -45, 22.5', 'error', 3000); return true; }
        put(d);
        return true;
      }
      return false;
    };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); };
    this.tool = tool;
    show();
    say();
  },

  // ================================================================== MIRROR
  /**
   * Mirror (MM: about a line picked - a duct's center line, a wall or a grid line of the background; DM: about a line
   * drawn with two clicks): mirrored copies of the duct lines picked (a piece: its whole line) and of the air devices.
   */
  startMirror2d({ draw = false } = {}) {
    const ws = this.ws, job = this.job;
    if (!job || !this.needPicks('mirror')) return;
    const W = this.pickedWholes();
    if (!W.lines.length && !W.devices.length) { toast('Mirror takes duct lines and air devices: pick a duct or an air device', 'info', 3500); return; }
    this.endTool();
    const tool = { kind: draw ? 'mirror-draw' : 'mirror-pick' };
    let a = null, axis = null, frame = 0;
    const job0 = clone(job);
    const lineIds = new Set(W.lines);
    const edit = (j, ax) => {
      const made = [];
      if (W.lines.length) { const r = mirrorLines(j, W.lines, ax.a, ax.b); if (!r.ok) return r; made.push(...r.made); }
      for (const tag of W.devices) {
        const t = j.terminals.find((x) => x.tag === tag);
        if (!t?.xy) continue;
        const q = mirrorPoint(t.xy, ax.a, ax.b);
        const r = arrayDevices(j, [tag], [[q[0] - t.xy[0], q[1] - t.xy[1]]]);
        if (!r.ok) return r;
      }
      return { ok: true, made, gone: [] };
    };
    const preview = () => {
      frame = 0;
      if (!axis) { ws.showJob(null); return; }
      const j = clone(job0);
      const res = edit(j, axis);
      tool.why = res.ok === false ? res.why : null;
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    const show = () => {
      this.clearDraw();
      if (a) this.drawMark(a);
      if (axis) this.drawLine([axis.a, axis.b], { marks: false });
      if (!frame) frame = requestAnimationFrame(preview);
    };
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      if (draw) {
        if (!a) { const at = this.pointAt(info); this.clearDraw(); if (at) this.drawMark(at.p); this.app.updateHint('Mirror: click the first point of the line to mirror about; Esc stops'); return; }
        const q = this.pointFrom(a, info);
        axis = q && len(sub(q, a)) >= 1 ? { a, b: q } : null;
        show();
        this.app.updateHint(axis ? 'Click the line\'s second point: the copies are mirrored about it; Esc stops' : 'Click the line\'s second point');
        return;
      }
      // (looking through what is mirrored: its own line is no line to mirror about)
      const ln = this.lineAt(info, { skip: (k) => lineIds.has(String(k || '').slice(4)) });
      axis = ln;
      show();
      this.app.updateHint(ln ? `Mirror about ${ln.word} — click to make the copies; Esc stops` : 'Mirror: point at the line to mirror about (a duct, a wall or a grid line); Esc stops');
    };
    tool.click = (info) => {
      if (draw && !a) { const at = this.pointAt(info); if (at) { a = at.p; show(); } return; }
      if (!axis) { toast(draw ? 'Click the line\'s second point' : 'Click a duct, a wall or a grid line to mirror about', 'info', 2500); return; }
      const ax = axis;
      this.endTool();
      this.apply(`Mirror ${W.lines.length + W.devices.length === 1 ? (W.lines[0] || W.devices[0]) : `${W.lines.length + W.devices.length} pieces`}`, (j) => edit(j, ax), {
        picks: (res) => (res.made || []).map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })),
      });
    };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); };
    this.tool = tool;
    tool.hintText = draw ? 'Mirror: click two points of the line to mirror about; Esc stops' : 'Mirror: point at the line to mirror about (a duct, a wall or a grid line); Esc stops';
    this.app.updateHint(tool.hintText);
  },

  // ================================================================== ALIGN
  /**
   * Align (AL): click the line to align to (a wall or a grid line of the background, or a duct's wall or center line),
   * then the duct to line up with it - its wall or center line nearer the click: its straight moves square to itself,
   * the ducts on each side stretching (as a drag). It stays on for the next; Esc stops.
   */
  startAlign2d() {
    const ws = this.ws, job = this.job;
    if (!job) return;
    this.endTool();
    const tool = { kind: 'align' };
    let ref = null, frame = 0, plan = null;
    const preview = () => {
      frame = 0;
      if (!plan) { ws.showJob(null); return; }
      const j = clone(ws.job);
      const res = shiftStraight(j, plan.ref, plan.v);
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      this.clearDraw();
      if (!ref) {
        const ln = this.lineAt(info, { walls: true });
        if (ln) this.drawLine([ln.a, ln.b], { marks: false });
        this.app.updateHint(ln ? `Align to ${ln.word}: click it, then the duct to line up` : 'Align: click the line to align to (a wall or a grid line, or a duct); Esc stops');
        return;
      }
      this.drawLine([ref.a, ref.b], { marks: false });
      const ln = this.lineAt(info, { walls: true, skip: ref.ref ? (k) => k === `run:${ref.ref.run}` : null });
      plan = null;
      if (ln?.ref) {
        const s = alignShift(ref, ln);
        if (s.v) { plan = { ref: ln.ref, v: s.v }; this.drawLine([ln.a, ln.b], { marks: false }); }
        this.app.updateHint(s.v ? `${ln.word} onto ${ref.word}: ${ws.fmt.long(len(s.v))} — click to line it up; Esc stops` : `${s.why} (Esc stops)`);
      } else this.app.updateHint(`Click the duct to line up with ${ref.word} (its wall or center line nearer the click); Esc stops`);
      if (!frame) frame = requestAnimationFrame(preview);
    };
    tool.click = (info) => {
      if (!ref) {
        ref = this.lineAt(info, { walls: true });
        if (!ref) toast('Click a wall or a grid line of the background, or a duct', 'info', 2500);
        return;
      }
      if (!plan) { toast('Click a duct that runs the same way, to line it up', 'info', 2500); return; }
      const p = plan;
      plan = null;
      this.apply(`Align ${p.ref.run}'s straight`, (j) => shiftStraight(j, p.ref, p.v), { picks: () => [] });
      // (on for the next one, to the same line)
      this.tool = tool;
    };
    tool.key = (e) => { if (e.key === 'Backspace' && ref) { ref = null; plan = null; ws.showJob(null); this.clearDraw(); return true; } return false; };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); };
    this.tool = tool;
    tool.hintText = 'Align: click the line to align to (a wall or a grid line, or a duct), then the duct to line up; Esc stops';
    this.app.updateHint(tool.hintText);
  },

  // ================================================================== OFFSET
  /**
   * Offset (OF): a copy of a duct line the distance typed off it, on the side the pointer is (Copy off: the straight
   * pointed at moves over instead, the ducts on each side stretching). It stays on for the next; Esc stops.
   */
  startOffset2d() {
    const ws = this.ws, app = this.app;
    if (!this.job) return;
    this.endTool();
    const tool = { kind: 'offset' };
    this.lastOffset ||= { dist: "2'", copy: true };
    const dlg = new CommandDialog(app, { title: 'OFFSET', icon: 'sketch-offset', onOK: () => {}, onCancel: () => {} });
    const fDist = dlg.text('odist', 'Distance', this.lastOffset.dist, { placeholder: "2', 18\"" });
    const fCopy = dlg.check ? dlg.check('ocopy', 'Copy', this.lastOffset.copy) : null;
    dlg.info('Point at a duct: the offset goes on the side the pointer is. Click to make it.');
    let plan = null, frame = 0;
    const dist = () => { try { return this.len(fDist.value); } catch { return NaN; } };
    const copying = () => (fCopy ? !!fCopy.value : true);
    const edit = (j, p) => (p.copy ? copyLines(j, [p.ref.run], [p.v[0], p.v[1], 0]) : shiftStraight(j, p.ref, p.v));
    const preview = () => {
      frame = 0;
      if (!plan) { ws.showJob(null); return; }
      const j = clone(ws.job);
      const res = edit(j, plan);
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      plan = null;
      const ln = this.lineAt(info);
      const D = dist();
      if (ln?.ref && D > 0) {
        const u = sub(ln.b, ln.a), L = len(u);
        const n = [-u[1] / L, u[0] / L];
        const q = this.planAt(info.x, info.y, 0);
        const side = q && ((q[0] - ln.a[0]) * n[0] + (q[1] - ln.a[1]) * n[1]) < 0 ? -1 : 1;
        plan = { ref: ln.ref, v: [n[0] * D * side, n[1] * D * side], copy: copying() };
      }
      if (!frame) frame = requestAnimationFrame(preview);
      app.updateHint(!(D > 0) ? `"${fDist.value}" is not a distance: 2', 18"` : plan ? `${plan.copy ? 'A copy of' : ''} ${ln.ref.run} ${ws.fmt.long(D)} over — click to make it; Esc stops` : 'Offset: point at a duct (the side the pointer is on is where it goes); Esc stops');
    };
    tool.click = () => {
      if (!plan) { toast('Point at a duct to offset', 'info', 2000); return; }
      const p = plan;
      this.lastOffset = { dist: fDist.value, copy: copying() };
      this.apply(`Offset ${p.ref.run} ${ws.fmt.long(len(p.v))}`, (j) => edit(j, p), {
        picks: (res) => (p.copy ? (res.made || []).map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })) : []),
      });
      this.tool = tool;
    };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); if (dlg.el.isConnected) dlg.close(true); };
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => { close(silent); if (this.tool === tool) this.endTool(); };
    this.tool = tool;
    tool.hintText = 'Offset: point at a duct (the side the pointer is on is where it goes); Esc stops';
    app.updateHint(tool.hintText);
  },

  // ================================================================== ARRAY
  /**
   * Array (AR): copies of the duct lines and air devices picked in a row - how many in all, and the second's place
   * (or the last's: Move To Last) - clicked from a point to a point, or typed how far after the first click.
   */
  startArray2d() {
    const ws = this.ws, app = this.app, job = this.job;
    if (!job || !this.needPicks('array')) return;
    const W = this.pickedWholes();
    if (!W.lines.length && !W.devices.length) { toast('Array takes duct lines and air devices: pick a duct or an air device', 'info', 3500); return; }
    this.endTool();
    const tool = { kind: 'array' };
    this.lastArray ||= { n: '3', to: 'second' };
    const dlg = new CommandDialog(app, { title: 'ARRAY', icon: 'pattern-rect', onOK: () => {}, onCancel: () => {} });
    const fN = dlg.text('an', 'Number', this.lastArray.n, { placeholder: '2 or more, the first one too' });
    const fTo = dlg.dropdown('ato', 'Move To', [{ value: 'second', label: 'Second (how far apart)' }, { value: 'last', label: 'Last (the whole row)' }], this.lastArray.to);
    dlg.info('Click a point, then where the second one goes (or the last, with Move To Last); or type how far after the first click.');
    let base = null, cur = null, frame = 0;
    const job0 = clone(job);
    const count = () => Math.round(Number(fN.value));
    const edit = (j, d) => {
      const offs = arrayOffsets(d, count(), { last: fTo.value === 'last' });
      const made = [];
      if (W.lines.length) { const r = arrayLines(j, W.lines, offs); if (!r.ok) return r; made.push(...r.made); }
      if (W.devices.length) { const r = arrayDevices(j, W.devices, offs); if (!r.ok) return r; }
      return { ok: true, made, gone: [] };
    };
    const preview = () => {
      frame = 0;
      if (!base || !cur || !(count() >= 2)) { ws.showJob(null); return; }
      const j = clone(job0);
      const res = edit(j, sub(cur, base));
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    const show = () => { this.clearDraw(); if (base) this.drawMark(base); if (base && cur) this.drawLine([base, cur], { marks: false }); if (!frame) frame = requestAnimationFrame(preview); };
    const put = (q) => {
      const n = count();
      if (!(n >= 2 && n <= 200)) { toast('Number: 2 to 200, the first one too', 'error', 3000); return; }
      const d = sub(q, base);
      this.lastArray = { n: fN.value, to: fTo.value };
      this.endTool();
      this.apply(`Array ${n} of ${W.lines.length + W.devices.length === 1 ? (W.lines[0] || W.devices[0]) : `${W.lines.length + W.devices.length} pieces`}`, (j) => edit(j, d));
    };
    const typed = typedLength(this, { last: () => base, toward: () => (cur ? sub(cur, base) : null), push: (q) => put(q) });
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      if (!base) { const at = this.pointAt(info); this.clearDraw(); if (at) this.drawMark(at.p); app.updateHint('Array: click the point to measure from; Esc stops'); return; }
      cur = this.pointFrom(base, info);
      show();
      if (cur) app.updateHint(`${ws.fmt.long(len(sub(cur, base)))} ${fTo.value === 'last' ? 'to the last' : 'apart'} — click to make ${count()} in all, or type how far; Esc stops`);
      typed.say();
    };
    tool.click = (info) => {
      if (!base) { const at = this.pointAt(info); if (at) { base = at.p; show(); } return; }
      const q = this.pointFrom(base, info);
      if (q) put(q);
    };
    tool.key = (e) => (base ? typed.key(e) : false);
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); if (dlg.el.isConnected) dlg.close(true); };
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => { close(silent); if (this.tool === tool) this.endTool(); };
    this.tool = tool;
    tool.hintText = 'Array: click the point to measure from, then where the second one goes; Esc stops';
    app.updateHint(tool.hintText);
  },

  // ================================================================== TRIM / EXTEND
  /**
   * Trim/Extend to Corner (TR): click a straight at the end of one duct line, then one of another: both run on (or are
   * cut back) to where they cross, and an elbow joins them. It stays on for the next pair; Esc stops.
   */
  startTrimCorner() {
    const ws = this.ws;
    if (!this.job) return;
    this.endTool();
    const tool = { kind: 'trim-corner' };
    let A = null, frame = 0, B = null;
    const straightAt = (info, skip = null) => {
      const hit = this.hitAt(info.x, info.y, skip ? { skip } : {});
      return hit?.ref?.run && (hit.ref.kind === 'straight' || hit.ref.kind === 'joint') ? { run: hit.ref.run, seg: hit.ref.seg, p: hit.point } : null;
    };
    const preview = () => {
      frame = 0;
      if (!A || !B) { ws.showJob(null); return; }
      const j = clone(ws.job);
      const res = trimToCorner(j, A, B);
      tool.why = res.ok === false ? res.why : null;
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
      this.app.updateHint(tool.why ? `${tool.why} (Esc stops)` : `${A.run} and ${B.run} to their corner — click to join them; Esc stops`);
    };
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      if (!A) { const s = straightAt(info); this.app.updateHint(s ? `${s.run}: click it, then the other duct` : 'Trim/Extend to Corner: click a duct, then the duct to meet it at a corner; Esc stops'); return; }
      const s = straightAt(info, (k) => k === `run:${A.run}`);
      if (s?.run !== B?.run || s?.seg !== B?.seg) { B = s; if (!frame) frame = requestAnimationFrame(preview); }
      if (!s) { ws.showJob(null); this.app.updateHint(`Then the duct to meet ${A.run} at a corner (Backspace: another first duct, Esc stops)`); }
    };
    tool.click = (info) => {
      if (!A) { A = straightAt(info); if (!A) toast('Click a straight duct', 'info', 2000); return; }
      const b = straightAt(info, (k) => k === `run:${A.run}`);
      if (!b) { toast('Click the other duct', 'info', 2000); return; }
      const a = A;
      A = null; B = null;
      ws.showJob(null);
      this.apply(`Trim/Extend ${a.run} and ${b.run} to a corner`, (j) => trimToCorner(j, a, b), { picks: () => [] });
      this.tool = tool;
    };
    tool.key = (e) => { if (e.key === 'Backspace' && A) { A = null; B = null; ws.showJob(null); return true; } return false; };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); };
    this.tool = tool;
    tool.hintText = 'Trim/Extend to Corner: click a duct, then the duct to meet it at a corner; Esc stops';
    this.app.updateHint(tool.hintText);
  },

  /**
   * Trim/Extend to a duct: click the duct to run onto, then each duct line to carry along its own line onto it (or cut
   * back to it): it taps on. The duct clicked first stays the one to run onto (Trim/Extend Multiple); Backspace
   * lets it go, Esc stops.
   */
  startTrimToDuct() {
    const ws = this.ws;
    if (!this.job) return;
    this.endTool();
    const tool = { kind: 'trim-duct' };
    let T = null, E = null, frame = 0;
    const straightAt = (info, skip = null) => {
      const hit = this.hitAt(info.x, info.y, skip ? { skip } : {});
      return hit?.ref?.run && (hit.ref.kind === 'straight' || hit.ref.kind === 'joint') ? { run: hit.ref.run, seg: hit.ref.seg, p: hit.point } : null;
    };
    const preview = () => {
      frame = 0;
      if (!T || !E) { ws.showJob(null); return; }
      const j = clone(ws.job);
      const res = extendToDuct(j, E, T);
      tool.why = res.ok === false ? res.why : null;
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
      this.app.updateHint(tool.why ? `${tool.why} (Esc stops)` : `${E.run} onto ${T.run} — click to carry it there; Esc stops`);
    };
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      if (!T) { const s = straightAt(info); this.app.updateHint(s ? `${s.run}: click it, the duct to run onto` : 'Trim/Extend to Duct: click the duct to run onto, then each duct to carry to it; Esc stops'); return; }
      const s = straightAt(info, (k) => k === `run:${T.run}`);
      if (s?.run !== E?.run || s?.seg !== E?.seg) { E = s; if (!frame) frame = requestAnimationFrame(preview); }
      if (!s) { ws.showJob(null); this.app.updateHint(`Click each duct to carry onto ${T.run} (Backspace: another duct to run onto, Esc stops)`); }
    };
    tool.click = (info) => {
      if (!T) { T = straightAt(info); if (!T) toast('Click the straight duct to run onto', 'info', 2000); return; }
      const e = straightAt(info, (k) => k === `run:${T.run}`);
      if (!e) { toast('Click the duct to carry onto it', 'info', 2000); return; }
      const t = T;
      E = null;
      ws.showJob(null);
      this.apply(`Trim/Extend ${e.run} to ${t.run}`, (j) => extendToDuct(j, e, t), { picks: () => [] });
      this.tool = tool;
    };
    tool.key = (e) => { if (e.key === 'Backspace' && T) { T = null; E = null; ws.showJob(null); return true; } return false; };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); };
    this.tool = tool;
    tool.hintText = 'Trim/Extend to Duct: click the duct to run onto, then each duct to carry to it; Esc stops';
    this.app.updateHint(tool.hintText);
  },

  // ================================================================== CREATE SIMILAR, PIN, NUDGE
  /** Create Similar (CS): the tool that makes another of what is picked, at its size, type and system. */
  createSimilar() {
    const p = this.picks[0];
    if (!p) { toast('Pick a duct, an air device or a unit to make another like it', 'info', 3000); return; }
    const job = this.job, r = p.ref;
    if (r.run) {
      const run = job.runs.find((x) => x.id === r.run);
      const seg = run && (run.segs[r.seg ?? 0] || run.segs[0]);
      if (seg?.size) this.lastDuct = { size: sizeText(seg.size), sys: run.sys };
      return this.startDuct();
    }
    if (r.terminal) {
      const t = job.terminals.find((x) => x.tag === r.terminal);
      if (t) this.lastDevice = { type: t.type || '', sys: t.sys || 'SA' };
      return this.startPlaceDevice();
    }
    if (r.equipment) {
      const e = job.equipment.find((x) => x.tag === r.equipment);
      if (e) this.lastUnit = { ...(this.lastUnit || { turn: '0' }), kind: e.type || this.lastUnit?.kind || 'FCU', size: e.size ? `${e.size.l}x${e.size.w}x${e.size.h}` : '' };
      return this.startPlaceUnit();
    }
    toast('Create Similar makes duct, air devices and units: a box comes from the takeoff', 'info', 3000);
    return undefined;
  },

  /** Pin (PN) or Unpin (UP) what is picked: a pinned duct line, air device, box or unit is not moved, turned or deleted. */
  pinPicked(on) {
    if (!this.needPicks(on ? 'pin' : 'unpin')) return null;
    const refs = this.picks.map((p) => p.ref);
    const keep = this.picks.slice();
    return this.apply(`${on ? 'Pin' : 'Unpin'} ${keep.length === 1 ? this.nameOf(keep[0]) : `${keep.length} pieces`}`, (j) => setPinned(j, refs, on), { picks: () => keep });
  },

  /** Is anything picked pinned? */
  pickedPinned() {
    const job = this.job;
    return this.picks.some((p) => {
      const r = p.ref;
      if (r.run) return !!job.runs.find((x) => x.id === r.run)?.pinned;
      if (r.terminal) return !!job.terminals.find((x) => x.tag === r.terminal)?.pinned;
      if (r.vav) return !!job.vavs.find((x) => x.tag === r.vav)?.pinned;
      if (r.equipment) return !!job.equipment.find((x) => x.tag === r.equipment)?.pinned;
      return false;
    });
  },

  /** The arrow keys: what is picked moves by d (plan inches), one undo step a press. */
  nudgePicked(d) {
    if (!this.picks.length || this.tool) return null;
    const refs = this.picks.map((p) => p.ref);
    if (refs.some((r) => r.kind === 'tee')) { toast('A tee stays where its ducts meet', 'info', 2500); return null; }
    if (refs.some((r) => r.hanger)) { toast('A hanger moves along its duct: type where in PROPERTIES > Along the line', 'info', 3000); return null; }
    return this.apply(`Nudge ${this.picks.length === 1 ? this.nameOf(this.picks[0]) : `${this.picks.length} pieces`}`, (j) => move(j, refs, [d[0], d[1], 0]));
  },
};
