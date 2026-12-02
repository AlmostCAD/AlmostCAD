// TAKEOFF's connectors (renderer UI): add AND connect all of the different fitting
// types, with every duct end, a box's inlet and discharge and an air device's neck a
// connector. Those of what is picked (and of what is under the pointer) are drawn in the view: a free one (a cap, an
// open end, a box side or a device with nothing on it) as an orange ring with a plus, a connected one as a small grey
// dot. A free connector is dragged onto what it connects to:
//   a duct end   onto a duct (a tap on it), onto another free end (one line), a box's side, a diffuser (flex to it),
//                a grille (a drop to it); dropped on nothing it moves the end; a click draws duct on from it
//   a device     onto a duct or a duct's end: flex from there; a click starts Flex from it
//   a box side   onto a duct's free end: that duct into the box
//   a unit's end onto a duct's free end: that duct onto the unit (round 7: a fan coil put in by hand); a click draws
//                duct from it
// The edits are edit.js's (connect, flexTo, move); each one undo step through TakeoffModify.apply.
import * as THREE from 'three';
import { toast } from '../ui/dom.js';
import { boxAtEnd, boxAtStart, boxInlets } from './job.js';
import { connect, flexTo, move, disconnect } from './edit.js';
import { closestOnRun } from './geometry.js';

const FREE_END = new Set(['cap', 'open', 'existing', 'continues', 'louver']);
const ORANGE = 0xf08a24;      // a free connector: the handle's pivot orange (manipulators.js)
const ORANGE_HOT = new THREE.Color(ORANGE).lerp(new THREE.Color(0xffffff), 0.4).getHex();  // under the pointer / the target: 40 % toward white (the handle's hover)
const DOT = 0x8a96a3;         // a connected one
const R_FREE = 8, R_HOT = 8, R_DOT = 4;   // pixels on screen
const SNAP_PX = 14;           // a connector this close to the pointer is the target
const SIDE_WORD = { in: 'inlet', hot: 'hot deck inlet', out: 'discharge' };
/** A box's port in words: a dual duct terminal's inlet is its cold deck's (round 7). */
const sideWord = (job, tag, side) => (side === 'in' && job?.vavs?.find((v) => v.tag === tag)?.dual ? 'cold deck inlet' : SIDE_WORD[side]);

/** The connector methods TakeoffModify takes on. */
export const connectorMethods = {
  /** Every connector of what is built: { id, kind: 'end' | 'port' | 'neck' | 'unit', key, at, dir, free, ... }. */
  connectorList() {
    const ws = this.ws, job = ws.job;
    if (!job || !ws.tm) return [];
    const out = [];
    for (const k of ws.order.slice(0, ws.shown)) {
      const i = k.indexOf(':');
      const kind = k.slice(0, i), id = k.slice(i + 1);
      const m = ws.tm.item(k);
      if (kind === 'run') {
        // (a riser alone's top and foot: nothing to draw on from or drag - its End row says what it is)
        for (const e of m.ends) if (!e.alone) out.push({ id: `end:${e.run}:${e.which}`, kind: 'end', key: k, run: e.run, which: e.which, at: e.at, dir: e.dir, size: e.size, free: FREE_END.has(e.kind), what: e.kind });
      } else if (kind === 'vav') {
        const part = m.parts.find((p) => p.kind === 'vav');
        if (!part) continue;
        const ins = boxInlets(job, id);
        const hasOut = job.runs.some((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === id);
        // (round 7: a dual duct terminal's cold and hot deck inlets, each a port of its own)
        out.push({ id: `port:${id}:in`, kind: 'port', key: k, vav: id, side: 'in', at: part.dual ? part.inlets[0].at : part.inletStart, dir: part.along.map((v) => -v), free: !ins.cold });
        if (part.dual) out.push({ id: `port:${id}:hot`, kind: 'port', key: k, vav: id, side: 'hot', at: part.inlets[1].at, dir: part.along.map((v) => -v), free: !ins.hot });
        out.push({ id: `port:${id}:out`, kind: 'port', key: k, vav: id, side: 'out', at: part.outlet, dir: part.along, free: !hasOut });
      } else if (kind === 'terminal') {
        const part = m.parts.find((p) => p.kind === 'diffuser' || p.kind === 'grille');
        const t = job.terminals.find((x) => x.tag === id);
        if (!part || !t) continue;
        const fed = !!(t.feed && !t.feed.noFlex) || job.collars.some((c) => c.grille === id) || job.runs.some((r) => (r.start.k === 'drop' && r.start.grille === id) || (r.end.k === 'drop' && r.end.grille === id));
        out.push({ id: `neck:${id}`, kind: 'neck', key: k, terminal: id, supply: t.sys === 'SA' && t.kind !== 'grille', at: [part.at[0], part.at[1], part.neckTop ?? part.at[2] + 9], dir: [0, 0, 1], free: !fed });
      } else if (kind === 'equipment') {
        // a unit's two ends (a fan coil's discharge and return): taken when a duct ends on the unit there
        const part = m.parts.find((p) => p.kind === 'unit');
        if (!part) continue;
        const on = job.runs.flatMap((r) => ['start', 'end'].filter((w) => r[w].k === 'unit' && r[w].tag === id).map((w) => (w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1])));
        // (each duct end takes the end of the unit it is nearer: on a unit shorter than half its width - a fan coil 23"
        // long, 46" wide - a duct on one end was within reach of the other one too, and nothing could go on it)
        const dist = (q, p) => Math.hypot(q[0] - p.at[0], q[1] - p.at[1]);
        const nearest = (q) => part.ports.reduce((b, p) => (dist(q, p) < dist(q, b) ? p : b));
        for (const p of part.ports) {
          const taken = on.some((q) => nearest(q) === p && dist(q, p) <= Math.max(12, part.size.w / 2));
          out.push({ id: `unit:${id}:${p.side}`, kind: 'unit', key: k, unit: id, side: p.side, at: p.at, dir: p.dir, free: !taken });
        }
      }
    }
    return out;
  },

  /** The connectors drawn now: those of what is picked and what is under the pointer; a drag shows every free one. */
  shownConnectors() {
    const t = this.tool;
    // (a drag: the connectors as they were when it started - the drop is drawn as it goes, and would show its target taken)
    const all = t?.conns || this.connectorList();
    if (t?.kind === 'connect-drag') return all.filter((c) => c.free || c.id === t.src.id);
    // (0.70.0) Fill Between Two Ends: every open end, to click
    if (t?.kind === 'fill') return all;
    if (t) return [];
    const keys = new Set(this.picks.map((p) => p.key));
    if (this.hover) keys.add(this.hover.key);
    if (this.hoverConn) keys.add(this.hoverConn.key);
    return all.filter((c) => keys.has(c.key));
  },

  /** Draw the connectors (called whenever the look of the takeoff is set again). */
  drawConnectors() {
    // (0.70.0) on a shop drawing's sheet: the sheet draws them (drawings/ducthost.js)
    if (this.onSheet) { this.onSheet.hostDirty?.(); return; }
    const g = this.connGroup;
    for (const c of [...g.children]) { g.remove(c); c.traverse((o) => o.material?.dispose()); }
    if (!this.ws.active || !this.ws.job) { this.connShown = []; this.vp.requestRender(); return; }
    const list = this.shownConnectors();
    this.connShown = list;
    const hot = new Set([this.hoverConn?.id, this.tool?.target?.conn?.id, this.tool?.src?.id].filter(Boolean));
    for (const c of list) {
      const glyph = new THREE.Group();
      glyph.userData = { at: c.at, r: c.free ? (hot.has(c.id) ? R_HOT : R_FREE) : R_DOT };
      const mat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
      if (c.free) {
        const col = hot.has(c.id) ? ORANGE_HOT : ORANGE;
        glyph.add(new THREE.Mesh(this.connGeo.ring, mat(col)));
        glyph.add(new THREE.Mesh(this.connGeo.disc, Object.assign(mat(0x1d2329), { opacity: 0.55 })));
        const a = new THREE.Mesh(this.connGeo.bar, mat(0xffffff)), b = new THREE.Mesh(this.connGeo.bar, mat(0xffffff));
        b.rotation.z = Math.PI / 2;
        glyph.add(a, b);
      } else glyph.add(new THREE.Mesh(this.connGeo.disc, mat(DOT)));
      glyph.children.forEach((m, i) => { m.renderOrder = 32 + i; m.userData.noPick = true; });
      glyph.position.set(...c.at);
      g.add(glyph);
    }
    this.placeConnectors();
    this.vp.requestRender();
  },

  /** Each glyph faces the camera and keeps its size on screen. */
  placeConnectors() {
    const cam = this.vp.nav.camera;
    for (const glyph of this.connGroup.children) {
      const p = glyph.position;
      glyph.quaternion.copy(cam.quaternion);
      glyph.scale.setScalar(this.vp.nav.worldPerPixel(p) * glyph.userData.r);
    }
  },

  /** The connector drawn at a screen point (canvas pixels), or null. freeOnly: only free ones. */
  connectorAt(x, y, list = this.connShown || [], { freeOnly = false, px = SNAP_PX } = {}) {
    if (this.onSheet) return this.onSheet.sheetConnectorAt(x, y, list, { freeOnly, px });
    let best = null, bd = px;
    for (const c of list) {
      if (freeOnly && !c.free) continue;
      const s = this.vp.toScreen(new THREE.Vector3(...c.at));
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  },

  /** The pointer over a connector (MODIFY with no tool): its hint; true when it is over one. */
  connectorHover(info) {
    const c = this.connectorAt(info.x, info.y);
    const was = this.hoverConn;
    this.hoverConn = c && (c.free || c.kind === 'end') ? c : null;
    if (was?.id !== this.hoverConn?.id) this.drawConnectors();
    if (!this.hoverConn) return false;
    this.vp.dom.style.cursor = 'grab';
    const c2 = this.hoverConn;
    this.app.updateHint(c2.kind === 'end'
      ? (c2.free ? `${c2.run}'s ${c2.which}: drag onto a duct, an open end, a box, a unit or an air device to connect it (Alt: just move it) · click to draw duct on from it` : `${c2.run}'s ${c2.which} (${c2.what}): drag it onto something else to connect it there (Alt: let go and just move it)`)
      : c2.kind === 'neck' ? `${c2.terminal}: drag onto a duct or a duct's end for flex from there, anywhere else to move it · click to start Flex`
        : c2.kind === 'unit' ? `${c2.unit}'s end: drag onto a duct's open end to run it onto the unit · click to draw duct from it`
          : `${c2.vav}'s ${sideWord(this.ws.job, c2.vav, c2.side)}: drag onto a duct's open end to run it into the box`);
    return true;
  },

  /** A press on a connector starts its drag (true: the press is taken). */
  connectorDown(info) {
    if (this.tool) return false;
    const c = this.connectorAt(info.x, info.y);
    if (!c || !(c.free || c.kind === 'end')) return false;
    this.startConnDrag(c, info);
    return true;
  },

  startConnDrag(src, info) {
    this.endTool();
    const tool = { kind: 'connect-drag', src, x0: info.x, y0: info.y, moved: false, target: null, frame: 0, base: JSON.parse(JSON.stringify(this.ws.job)), conns: this.connectorList() };
    tool.p0 = this.planAt(info.x, info.y, src.at[2]);
    tool.move = (inf) => {
      if (!tool.moved && Math.hypot(inf.x - tool.x0, inf.y - tool.y0) < 5) return;
      tool.moved = true;
      // over a panel: what is under it cannot be seen - nothing is aimed at, and letting go there leaves it as it was
      if (!this.overCanvas(inf)) {
        tool.target = null;
        tool.last = { x: inf.x, y: inf.y };
        this.clearDraw();
        if (tool.frame) { cancelAnimationFrame(tool.frame); tool.frame = 0; }
        this.ws.showJob(null);
        this.app.updateHint('Over a panel — let go to leave it as it was (Esc stops)');
        this.vp.dom.style.cursor = 'grabbing';
        return;
      }
      tool.target = this.dropTarget(src, inf);
      tool.last = { x: inf.x, y: inf.y };
      this.clearDraw();
      // what the drop would make, drawn as it goes (0.30): the edit on a copy of the takeoff
      if (!tool.frame) tool.frame = requestAnimationFrame(() => {
        tool.frame = 0;
        const e = this.dropEdit(src, tool.target);
        if (!e) { this.ws.showJob(null); return; }
        const j = JSON.parse(JSON.stringify(tool.base));
        const res = e.fn(j);
        // (not checked while it is carried: the end let go of is no problem until it is put down)
        if (res?.ok !== false) this.ws.showJob(j, { checks: false }); else this.ws.showJob(null);
      });
      if (tool.target) {
        this.drawLine([src.at, tool.target.at]);
        this.app.updateHint(`${tool.target.word || 'Not something it connects to'} — let go to ${tool.target.word ? 'make it' : 'leave it'} (Esc stops)`);
      }
      this.vp.dom.style.cursor = tool.target?.word ? 'copy' : 'grabbing';
      this.drawConnectors();
    };
    tool.up = (inf) => {
      // (where the pointer let go: a quick flick lands there; let go where the hint was shown, what the hint said - round
      // 7: "RA-1 drops to R-1 - let go to make it", looked for again under the drawn drop, only moved RA-1's end)
      const off = inf && tool.moved && !this.overCanvas(inf);
      if (!off && inf && tool.moved && (!tool.last || Math.hypot(inf.x - tool.last.x, inf.y - tool.last.y) > 2)) tool.target = this.dropTarget(src, inf);
      const t = off ? null : tool.target, moved = tool.moved;
      this.endTool();
      if (off) { this.app.updateHint(''); toast('Let go over a panel: nothing changed', 'info', 2500); return; }
      if (!moved) {
        // a click: draw on from a free end; flex from a device
        if (src.kind === 'end' && src.free) this.startDuct({ from: { run: src.run, which: src.which } });
        else if (src.kind === 'neck') this.startFlex(src.terminal);
        else if (src.kind === 'unit') this.startDuct({ fromUnit: { tag: src.unit, at: src.at, dir: src.dir } });
        // a click on a connected end picks what is there (a tap's collar, a riser): PROPERTIES says what it is and
        // what can be done with it (round 7: a click on a collar did nothing)
        else if (src.kind === 'end') this.click(inf || { x: tool.x0, y: tool.y0 });
        else toast(`Drag ${src.vav}'s ${sideWord(this.ws.job, src.vav, src.side)} onto a duct's open end`, 'info', 3000);
        return;
      }
      this.dropOn(src, t);
      // what is under the pointer now, and its hint
      if (inf) this.pointerMove(inf); else this.app.updateHint('');
    };
    tool.end = () => {
      if (tool.frame) cancelAnimationFrame(tool.frame);
      this.ws.showJob(null);
      this.drawConnectors();
    };
    this.tool = tool;
    this.vp.dom.style.cursor = 'grabbing';
    this.drawConnectors();
  },

  /**
   * What a dragged connector would connect to at the pointer: { at, word, conn? (a connector), duct? + point (a
   * duct's side), free? (a plan spot: the end moves there) } or null.
   */
  dropTarget(src, inf) {
    const all = this.tool?.conns || this.connectorList();
    // (the takeoff as it was when the drag started: while it is carried the view shows the drop made on a copy - round 7,
    // after the first frame an end dragged onto a main read as already tapped on it, "slides along", and the drop slid a
    // capped end's whole line)
    const job = this.tool?.kind === 'connect-drag' && this.tool.base ? this.tool.base : this.job;
    // Alt: the end just moves, nothing is connected
    if (inf.e?.altKey) {
      const q = this.planAt(inf.x, inf.y, src.at[2]);
      return q && src.kind === 'end' ? { free: q, at: [q[0], q[1], src.at[2]], word: `${src.run}'s ${src.which} ${src.free ? 'moves' : 'lets go and moves'} here (Alt: nothing connected)` } : null;
    }
    // 1. a connector near the pointer that it can connect to
    const fits = all.filter((c) => {
      if (c.id === src.id) return false;
      if (src.kind === 'end') return c.free && !(c.kind === 'end' && c.run === src.run) || (c.kind === 'neck');
      return c.kind === 'end' && c.free;
    });
    // (an end only joins another end at about its own height: not one a whole duct above or below)
    const c = this.connectorAt(inf.x, inf.y, fits.filter((f) => !(f.kind === 'end' && src.kind === 'end') || Math.abs(f.at[2] - src.at[2]) <= Math.max(24, (f.size?.d || 0) + (src.size?.d || 0))));
    if (c) return { conn: c, at: c.at, word: this.dropWord(src, { conn: c }) };
    // (looking through the dragged duct itself: its drop is drawn as it goes, right under the pointer)
    const hit = this.hitAt(inf.x, inf.y, src.kind === 'end' ? { skip: (k) => k === `run:${src.run}` } : {});
    // (a branch's tap dragged along its own main slides the whole branch, square: 0.30, the verifier's slanted branch)
    const tapOn = src.kind === 'end' ? job.runs.find((x) => x.id === src.run)?.[src.which] : null;
    const mainId = tapOn?.k === 'tap' ? tapOn.on : null;
    const slideTo = (p) => {
      const m = job.runs.find((x) => x.id === mainId);
      if (!m) return null;
      const c = closestOnRun(m, p);
      return c && { slide: true, duct: mainId, point: c.at.slice(0, 2), at: [c.at[0], c.at[1], src.at[2]], word: `${src.run}'s tap slides along ${mainId}` };
    };
    if (mainId && hit?.key === `run:${mainId}`) { const t = slideTo([hit.point[0], hit.point[1]]); if (t) return t; }
    // 2. a duct under the pointer: a tap onto it (an end), flex off it (a device)
    if (hit?.key.startsWith('run:') && hit.ref.run && hit.ref.kind !== 'line' && src.kind !== 'port' && !(src.kind === 'end' && hit.ref.run === src.run)) {
      const r = job.runs.find((x) => x.id === hit.ref.run);
      const t = { duct: hit.ref.run, point: [hit.point[0], hit.point[1]], at: hit.point, sys: r?.sys };
      return { ...t, word: this.dropWord(src, t) };
    }
    // 3. a device under the pointer (a duct end onto a diffuser, a grille, a box)
    if (src.kind === 'end' && hit?.ref.terminal) {
      const n = all.find((x) => x.kind === 'neck' && x.terminal === hit.ref.terminal);
      if (n) return { conn: n, at: n.at, word: this.dropWord(src, { conn: n }) };
    }
    if (src.kind === 'end' && hit?.ref.vav) {
      const ports = all.filter((x) => x.kind === 'port' && x.vav === hit.ref.vav && x.free);
      const p = ports.sort((a, b) => Math.hypot(a.at[0] - hit.point[0], a.at[1] - hit.point[1]) - Math.hypot(b.at[0] - hit.point[0], b.at[1] - hit.point[1]))[0];
      if (p) return { conn: p, at: p.at, word: this.dropWord(src, { conn: p }) };
    }
    // 4. nothing: a duct's end stretches or shortens its straight (square, 0.30: the elbows stay as they are; Alt moves
    // it anywhere) - a box's or a device's connector has nowhere to go on its own
    let q = this.planAt(inf.x, inf.y, src.at[2]);
    if (!q) return null;
    if (mainId) { const t = slideTo(q); if (t) return t; }
    if (src.kind === 'end' && src.dir && Math.hypot(src.dir[0], src.dir[1]) > 1e-9) {
      const u = [src.dir[0], src.dir[1]], L = Math.hypot(u[0], u[1]);
      const t = ((q[0] - src.at[0]) * u[0] + (q[1] - src.at[1]) * u[1]) / (L * L);
      q = [src.at[0] + u[0] * t, src.at[1] + u[1] * t];
    }
    // (a device moves by how far the pointer went, wherever on it the press was)
    const p0 = this.tool?.p0;
    if (src.kind === 'neck' && p0) q = [src.at[0] + q[0] - p0[0], src.at[1] + q[1] - p0[1]];
    // (an air device's connector dragged where there is nothing to connect to moves the device: on a small one the
    // connector covers it all)
    const word = src.kind === 'end' ? (src.free ? `Moves ${src.run}'s ${src.which} here` : `${src.run}'s ${src.which} lets go and moves here`)
      : src.kind === 'neck' ? `Moves ${src.terminal} here` : '';
    return { free: q, at: [q[0], q[1], src.at[2]], word };
  },

  /** What a drop does, in shop words. */
  dropWord(src, t) {
    const c = t.conn;
    if (src.kind === 'end') {
      if (t.duct) return `${src.run} taps onto ${t.duct}`;
      if (c?.kind === 'end') return `${src.run} and ${c.run} become one line`;
      if (c?.kind === 'port') return `${src.run} into ${c.vav}'s ${sideWord(this.ws.job, c.vav, c.side)}`;
      if (c?.kind === 'neck') return `${src.run} drops to ${c.terminal}`;
      if (c?.kind === 'unit') return `${src.run} onto ${c.unit}`;
    }
    if (src.kind === 'unit' && c?.kind === 'end') return `${c.run} onto ${src.unit}`;
    if (src.kind === 'neck') {
      if (t.duct) return `Flex to ${src.terminal} off ${t.duct}`;
      if (c?.kind === 'end') return `Flex to ${src.terminal} off ${c.run}'s ${c.which}`;
    }
    if (src.kind === 'port' && c?.kind === 'end') return `${c.run} into ${src.vav}'s ${sideWord(this.ws.job, src.vav, src.side)}`;
    return '';
  },

  /** The edit a drop makes: { label, fn(job), picks } or null (nothing to do). */
  dropEdit(src, t) {
    if (!t || !t.word) return null;
    const c = t.conn;
    const line = (id) => () => [{ key: `run:${id}`, ref: { run: id, kind: 'line' } }].filter((p) => this.ws.isBuilt(p.key) || this.job.runs.some((r) => r.id === id));
    if (src.kind === 'end') {
      const end = { run: src.run, which: src.which };
      if (t.slide) {
        const d = [t.point[0] - src.at[0], t.point[1] - src.at[1], 0];
        return { label: `Slide ${src.run}'s tap`, fn: (job) => move(job, [{ run: src.run, kind: 'collar', which: src.which }], d), picks: line(src.run) };
      }
      if (t.free) {
        const d = [t.free[0] - src.at[0], t.free[1] - src.at[1], 0];
        // a connected end dragged away lets go of what it was on, then moves
        const end2 = [{ run: src.run, kind: 'end', which: src.which }];
        return {
          label: `${src.free ? 'Move' : 'Disconnect and move'} ${src.run}'s ${src.which}`,
          fn: (job) => {
            if (!src.free) { const x = disconnect(job, end); if (!x.ok) return x; }
            return move(job, end2, d);
          },
          picks: line(src.run),
        };
      }
      // onto a unit: the end goes to the unit's end, square to it, and is on the unit
      if (c?.kind === 'unit') return { label: t.word, fn: (job) => onUnit(job, end, src.at, c), picks: line(src.run) };
      // (a device: where it is shown - a grille on a collar is drawn under its duct, not at its tag)
      const to = t.duct ? { run: t.duct, point: t.point } : c.kind === 'end' ? { run: c.run, which: c.which } : c.kind === 'port' ? { vav: c.vav, side: c.side } : { terminal: c.terminal, at: c.at };
      return { label: t.word, fn: (job) => connect(job, end, to), picks: line(src.run) };
    }
    if (src.kind === 'neck' && t.free) {
      const d = [t.free[0] - src.at[0], t.free[1] - src.at[1], 0];
      const ref = { terminal: src.terminal, part: 'device' };
      return { label: `Move ${src.terminal}`, fn: (job) => move(job, [ref], d), picks: () => [{ key: `terminal:${src.terminal}`, ref }] };
    }
    if (src.kind === 'neck') {
      const at = t.duct ? { run: t.duct, point: t.point } : { run: c.run, which: c.which };
      return { label: t.word, fn: (job) => flexTo(job, src.terminal, at), picks: () => [{ key: `terminal:${src.terminal}`, ref: { terminal: src.terminal, part: 'device' } }] };
    }
    if (src.kind === 'port' && c?.kind === 'end') return { label: t.word, fn: (job) => connect(job, { run: c.run, which: c.which }, { vav: src.vav, side: src.side }), picks: line(c.run) };
    if (src.kind === 'unit' && c?.kind === 'end') return { label: t.word, fn: (job) => onUnit(job, { run: c.run, which: c.which }, c.at, src), picks: line(c.run) };
    return null;
  },

  /** Make the connection a drag ended on (one undo step). */
  dropOn(src, t) {
    const e = this.dropEdit(src, t);
    if (e) this.apply(e.label, e.fn, { picks: e.picks });
  },
};

/**
 * A duct's end put on a unit's end (u: its connector): an end already on that face of the unit stays where it is (a fan
 * coil's discharge off to one side); else it goes to the middle of the face. Then it is on the unit.
 */
function onUnit(job, end, endAt, u) {
  const r = job.runs.find((x) => x.id === end.run);
  if (r && r[end.which].k !== 'open' && r[end.which].k !== 'cap') { const x = disconnect(job, end); if (!x.ok) return x; }
  const e = job.equipment.find((x) => x.tag === u.unit);
  const off = [endAt[0] - u.at[0], endAt[1] - u.at[1]];
  const dl = Math.hypot(u.dir[0], u.dir[1]) || 1, ax = [u.dir[0] / dl, u.dir[1] / dl];
  const along = off[0] * ax[0] + off[1] * ax[1], side = -off[0] * ax[1] + off[1] * ax[0];
  const onFace = Math.abs(along) <= 6 && Math.abs(side) <= (e?.size?.w ?? 24) / 2;
  const d = onFace ? [0, 0, 0] : [u.at[0] - endAt[0], u.at[1] - endAt[1], 0];
  if (Math.hypot(d[0], d[1]) > 0.01) { const m = move(job, [{ run: end.run, kind: 'end', which: end.which }], d); if (m.ok === false) return m; }
  return connect(job, end, { equipment: u.unit });
}

/** Set TakeoffModify up for its connectors (its constructor calls this). */
export function initConnectors(mod) {
  mod.connGroup = new THREE.Group();
  mod.connGroup.name = 'takeoff-connectors';
  mod.vp.groups.takeoff.add(mod.connGroup);
  mod.connGeo = { ring: new THREE.RingGeometry(0.72, 1, 28), disc: new THREE.CircleGeometry(0.72, 24), bar: new THREE.PlaneGeometry(1.05, 0.2) };
  mod.connShown = [];
  mod.hoverConn = null;
  mod.vp.on('beforeRender', () => { if (mod.connGroup.children.length) mod.placeConnectors(); });
}
