// Grips (0.106.0, part B3): what a picked element can be pulled by, on the plan. A wall shows a round grip at each end and a move grip at
// its middle; a floor or a ceiling shows one at each corner. A press on a grip and a move past 5 px drags it: the element is shown as it
// will be (Live.preview, one a frame), and letting go is ONE undo step. Shift holds a wall end straight to its other end, Alt keeps a
// wall end or a moved wall from joining the walls it meets, Esc puts it back. A kind with no edit path (roof, stair, grid line, room) shows
// no grip at all: PROPERTIES says "delete it and draw it again" (nothing dead is drawn).
//
//   const grips = new Grips(ws)       ws: the BuildingWorkspace
//   grips.paint()                     the grips of the picked element are drawn again (the pick, the level or the model changed)
//   grips.pointerDown(info) -> bool   a press on a grip takes it   grips.pointerMove(info) -> bool   grips.pointerUp(info) -> bool
//   grips.key(e) -> bool              Esc puts a drag back   grips.dispose()
import * as THREE from 'three';
import { DrawLayer } from '../view/drawlayer.js';
import { COLORS } from '../view/viewport.js';
import { toast } from '../ui/dom.js';
import { planCtx } from './drawtools.js';
import { endRequest, cornerRequest, moveRequest, modelPt } from './editlogic.js';
import { MM_PER_IN } from './read.js';
import { hudPoint } from './drawtools.js';
import { HudBoxes } from '../ui/hud.js';

const HIT_PX = 8;
const DRAG_PX = 5;

export class Grips {
  constructor(ws) {
    this.ws = ws;
    this.vp = ws.vp;
    this.draw = new DrawLayer(this.vp, this.vp.groups.building, { name: 'building-grips' });
    this.list = [];      // [{ kind: 'end' | 'move' | 'corner', id, which, p: [x, y] plan inches }]
    this.hot = null;
    this.drag = null;
    this.frame = 0;
    this.token = 0;
    // a length typed while a grip is dragged (the value boxes at the cursor, as in the draw and edit tools): Enter puts it there
    this.hud = new HudBoxes(ws.app, {
      onChange: () => this.retarget(),
      onEnter: () => this.commit(),
      onEscape: () => { this.vp.dom.focus(); this.cancel(); },
    });
  }

  get O() { return this.ws.cur?.prepared?.origin || [0, 0, 0]; }
  get z() { return (this.ws.levelInfo()?.z ?? 0) + 1.5; }
  get host() { return this.ws.app.buildingLive; }
  get on() { return this.ws.active && this.ws.mode === 'plan' && !this.ws.tools.running && this.ws.cur; }

  /** The grips of what is picked: one element, in a plan. */
  handles() {
    const ws = this.ws, live = this.host?.live;
    const ids = ws.pickedIds();
    if (!this.on || !live || ids.length !== 1) return [];
    const id = ids[0], rec = live.head.elements[id], info = live.building().info[id];
    if (!rec || !info || info.real === false || (info.level && ws.level && info.level !== ws.level)) return [];
    const O = this.O;
    const pl = (q) => [q.x / MM_PER_IN - O[0], q.y / MM_PER_IN - O[1]];
    if (rec.kind === 'wall' && rec.start && rec.end) {
      const a = pl(rec.start), b = pl(rec.end);
      return [{ kind: 'end', id, which: 'start', p: a }, { kind: 'end', id, which: 'end', p: b }, { kind: 'move', id, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }];
    }
    if ((info.kind === 'floor' || info.kind === 'ceiling' || (info.kind === 'roof' && rec.kind === 'slab')) && Array.isArray(rec.outline)) {
      return rec.outline.map((q, i) => ({ kind: 'corner', id, which: i, p: pl(q) }));
    }
    return [];
  }

  paint() {
    if (this.drag) return;
    this.draw.clear();
    this.list = this.handles();
    for (const g of this.list) this.mark(g, g === this.hot);
    this.vp.requestRender();
  }
  mark(g, lit) {
    const p = [g.p[0], g.p[1], this.z];
    const s = this.vp.nav.worldPerPixel(new THREE.Vector3(...p)) * (g.kind === 'move' ? 5 : 4.5);
    const geo = g.kind === 'move' ? new THREE.BoxGeometry(s * 1.6, s * 1.6, s * 1.6) : new THREE.SphereGeometry(s, 12, 10);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: lit ? COLORS.hoverFace : COLORS.selFace, depthTest: false, transparent: true }));
    m.position.set(...p);
    m.renderOrder = 32;
    m.userData.noPick = true;
    this.draw.group.add(m);
  }

  /** The grip under the pointer (within HIT_PX), or null. */
  hit(x, y) {
    let best = null, bd = HIT_PX;
    for (const g of this.list) {
      const s = this.vp.toScreen([g.p[0], g.p[1], this.z]);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= bd) { bd = d; best = g; }
    }
    return best;
  }

  pointerDown(info) {
    if (info.button !== 0 || !this.list.length) return false;
    const g = this.hit(info.x, info.y);
    if (!g) return false;
    this.drag = { g, x0: info.x, y0: info.y, moved: false, to: null, base: g.p };
    try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ }
    return true;
  }

  pointerMove(info) {
    const d = this.drag;
    if (!d) {
      if (!this.list.length || !this.on) return false;
      const g = this.hit(info.x, info.y);
      if (g !== this.hot) { this.hot = g; this.repaint(); }
      if (g) { this.vp.dom.style.cursor = 'grab'; return true; }
      return false;
    }
    if (!d.moved && Math.hypot(info.x - d.x0, info.y - d.y0) <= DRAG_PX) return true;
    if (!d.moved) { d.moved = true; this.vp.dom.style.cursor = 'grabbing'; }
    const T = this.ws.tools;
    const from = d.g.kind === 'end' ? this.otherEnd(d.g) : d.g.kind === 'move' ? d.g.p : null;
    const s = T.at(info, from, { z: this.z });
    if (!s) return true;
    d.free = d.g.kind === 'move' && info.shift ? this.straight(d.g.p, s.p) : s.p;
    d.word = s.word;
    d.alt = info.alt;
    d.ptr = { x: info.x, y: info.y };
    this.retarget();
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.ghost(); });
    return true;
  }

  /** The target from the pointer and what is typed (Length, Angle: from where the grip was). */
  retarget() {
    const d = this.drag;
    if (!d?.free) return;
    const typed = this.hud.active ? this.hud.values() : [];
    const hp = hudPoint(d.base, d.free, typed);
    d.to = hp.typed ? hp.p : d.free;
    d.typed = hp.typed;
    this.hud.show([{ label: 'Length', value: this.ws.fmt.long(hp.length), kind: 'length' }, { label: 'Angle', value: `${Math.round(hp.angle * 10) / 10 % 360} deg`, kind: 'angle' }], d.ptr.x, d.ptr.y);
    this.paintDrag();
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.ghost(); });
  }

  /** Enter in a value box: the drag ends where it is typed. */
  commit() {
    const d = this.drag;
    if (!d?.moved || !d.to) return;
    this.vp.dom.focus();
    return this.finish(d, d.alt);
  }

  async pointerUp(info) {
    const d = this.drag;
    if (!d) return false;
    try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
    return this.finish(d, info.alt);
  }

  async finish(d, alt) {
    this.drag = null;
    this.hud.hide();
    this.vp.dom.style.cursor = '';
    this.ws.tools.clearGhost();
    this.ws.app.updateHint('');
    if (!d.moved || !d.to) { this.paint(); return true; }
    let res;
    try { res = this.request(d, alt); } catch (e) { toast(e.message, 'error', 5000); this.paint(); return true; }
    const r = await this.host.run(res.cmd, res.label);
    if (!r.ok) toast(r.message || 'It could not be moved', 'error', 5000);
    this.paint();
    return true;
  }

  key(e) {
    if (e.key === 'Escape' && this.drag) { this.cancel(); return true; }
    if (this.drag?.moved && /^[0-9.]$/.test(e.key) && !e.ctrlKey && !e.metaKey) return this.hud.focusWith(e.key);
    return false;
  }
  cancel() {
    this.drag = null;
    this.hud.hide();
    this.vp.dom.style.cursor = '';
    this.ws.tools.clearGhost();
    this.ws.app.updateHint('');
    this.paint();
  }

  otherEnd(g) { return this.list.find((x) => x.kind === 'end' && x.which !== g.which)?.p || g.p; }
  straight(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1]; return Math.abs(dx) >= Math.abs(dy) ? [b[0], a[1]] : [a[0], b[1]]; }
  /** The engine command the drag makes now (a refusal throws its words). */
  request(d, alt) {
    const live = this.host.live;
    const ctx = planCtx(live, this.ws.level, { preview: false });
    const O = this.O;
    const g = d.g;
    if (g.kind === 'end') return endRequest(ctx, g.id, g.which, modelPt(d.to, O), { disjoin: !!alt });
    if (g.kind === 'corner') return cornerRequest(ctx, g.id, g.which, modelPt(d.to, O));
    return moveRequest(ctx, [g.id], [d.to[0] - g.p[0], d.to[1] - g.p[1]], { disjoin: !!alt });
  }

  repaint() { this.draw.clear(); for (const g of this.list) this.mark(g, g === this.hot); this.vp.requestRender(); }
  paintDrag() {
    const d = this.drag;
    this.draw.clear();
    for (const g of this.list) if (g !== d.g) this.mark(g, false);
    const z = this.z;
    this.draw.line([[d.base[0], d.base[1], z], [d.to[0], d.to[1], z]], { marks: false });
    this.mark({ ...d.g, p: d.to }, true);
    const len = Math.hypot(d.to[0] - d.base[0], d.to[1] - d.base[1]);
    const what = d.g.kind === 'end' ? 'wall end' : d.g.kind === 'corner' ? 'corner' : 'wall';
    this.ws.app.updateHint(`The ${what} moves ${this.ws.fmt.long(len)}${d.word && d.word !== 'here' ? ` (${d.word})` : ''} — let go to keep it (Shift: straight${d.g.kind === 'corner' ? '' : '; Alt: leave what is joined'}; Esc puts it back) — or type how far`);
  }
  async ghost() {
    const d = this.drag;
    if (!d?.to) return;
    let res;
    const live = this.host.live;
    try {
      const ctx = planCtx(live, this.ws.level, { preview: true });
      const O = this.O, g = d.g;
      res = g.kind === 'end' ? endRequest(ctx, g.id, g.which, modelPt(d.to, O), { disjoin: !!d.alt })
        : g.kind === 'corner' ? cornerRequest(ctx, g.id, g.which, modelPt(d.to, O))
          : moveRequest(ctx, [g.id], [d.to[0] - g.p[0], d.to[1] - g.p[1]], { disjoin: !!d.alt });
    } catch (e) { this.ws.tools.clearGhost(); this.ws.app.updateHint(`${e.message} — move it somewhere else (Esc puts it back)`); return; }
    if (this.drag !== d) return;
    await this.ws.tools.showPreview(res.cmd);
  }

  dispose() { this.hud.hide(); this.draw.dispose(); }
}
