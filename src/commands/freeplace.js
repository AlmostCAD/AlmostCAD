// Free placement (0.107.0): an inserted part or frame member that is not tied to a hole, a face or a sketch line. The
// dialog's X / Y / Z (Start X / Y / Z for a member) are length parameters like Offset and Rotation; the canvas shows
// Move/Copy's handle on that point (TriadManip: arrows, plane squares, the centre ball) and its value box by the part of
// the handle being dragged (src/ui/handlehud.js). A drag lands on 1/16" (Shift: free), the preview follows the pointer.
import { TriadManip } from '../view/manipulators.js';
import { dirVec } from '../doc/freedirs.js';
import { handleHud, refreshHandleHud } from '../ui/handlehud.js';

const LEN_STEP = 1 / 16;
const snapTo = (v, step) => (step ? Math.round(v / step) * step : v);

export { dirVec };
const opts = (names) => names.map((v) => ({ value: v, label: v }));
export const ALONG_OPTIONS = opts(['+Z', '-Z', '+X', '-X', '+Y', '-Y']);
export const MEMBER_DIR_OPTIONS = opts(['+X', '-X', '+Y', '-Y', '+Z', '-Z']);

/**
 * Write a free entry's parameters into feature `f` (kept when editing): rows = [[key, input, kind, comment]]. Returns the
 * entry with those keys set (the caller adds the rest and stores it).
 */
export function writeFreeParams(cmd, f, doc, prev, rows) {
  const holder = { id: f.id, ...(prev && prev.kind === 'free' ? prev : {}) };
  for (const [key, inp, kind, comment] of rows) cmd.param(holder, doc, key, inp, kind, comment);
  const { id, ...rest } = holder;
  return { kind: 'free', ...rest };
}

/**
 * The handle on a free point. fields = the three X / Y / Z dialog inputs; active() says whether the dialog is placing free
 * (Placement empty). The command calls sync() from updateManips() and hands the shown preview form back through
 * `previewShown` (the form carries `_pos`, where the drawn preview was made).
 */
export class FreeHandle {
  constructor(cmd, fields, active) {
    this.cmd = cmd; this.app = cmd.app; this.fields = fields; this.active = active;
    this.manip = null; this.hud = null; this.drag0 = null; this.shown = null;
    cmd.offs.push(this.app.on('previewShown', (form) => { this.shown = form?._pos || null; this.liveShow(); }));
    cmd.offs.push(() => { this.hideHud(); this.reset(); });
  }

  pos() { return this.fields.map((f) => (f.ok ? f.value : 0)); }
  frame() { return { o: this.pos(), x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }; }

  /** The handle exists while the part is free and the point is valid; it follows the fields. */
  sync() {
    const want = this.active() && this.fields.every((f) => f.ok);
    if (want && !this.manip) {
      this.manip = new TriadManip(this.app, {
        frame: this.frame(), parts: { rings: false },
        onStart: (hd) => this.dragStart(hd), onDrag: (hd, v, info) => this.dragMove(hd, v, info), onEnd: () => { this.drag0 = null; },
      });
      this.cmd.manips.push(this.manip);
    } else if (!want && this.manip) {
      this.hideHud();
      this.cmd.manips = this.cmd.manips.filter((m) => m !== this.manip);
      this.manip.dispose();
      this.manip = null;
    } else if (this.manip) this.manip.set(this.frame());
    this.placeHud();
  }

  lenText(v) {
    const app = this.app, t = app.fmtLen(v);
    try { if (Math.abs(app.doc.evalExpr(t, 'length') - v) < 1e-7) return t; } catch { /* fall through */ }
    return `${+v.toFixed(6)} in`;
  }

  dragStart(hd) {
    this.drag0 = { pos: this.pos() };
    this.hideHud();
    // as Move's: an arrow gets its box, a plane square two, the centre ball none
    const fl = hd.kind === 'axis' ? [this.fields[hd.axes[0]]] : hd.kind === 'plane' ? hd.axes.map((k) => this.fields[k]) : [];
    if (fl.length && this.manip) this.hud = { ...handleHud(this.app, fl, this.manip.anchorPoint(hd)), hd };
  }

  dragMove(hd, v, info = {}) {
    const s = this.drag0;
    if (!s) return;
    const step = info.shift ? 0 : LEN_STEP;
    const axes = hd.kind === 'center' ? [0, 1, 2] : hd.axes;
    for (let i = 0; i < axes.length; i++) {
      const k = axes[i];
      this.fields[k].expr = this.lenText(snapTo(s.pos[k] + v[i], step));
    }
    this.cmd.dlg._changed(this.fields[axes[0]].id);
    if (this.hud) { refreshHandleHud(this.hud); this.placeHud(); }
  }

  placeHud() { if (this.hud && this.manip) this.hud.label.set(this.manip.anchorPoint(this.hud.hd)); }
  hideHud() { this.hud?.label.remove(); this.hud = null; }

  /** The drawn preview follows the fields at once, while the kernel catches up. */
  liveShow() {
    const g = this.app.vp.groups.preview;
    if (!this.shown || !g.children.length) { this.reset(); return; }
    const p = this.pos(), s = this.shown;
    g.matrixAutoUpdate = false;
    g.matrix.makeTranslation(p[0] - s[0], p[1] - s[1], p[2] - s[2]);
    g.matrixWorldNeedsUpdate = true;
    this.app.vp.requestRender();
  }
  reset() {
    const g = this.app.vp.groups.preview;
    if (g.matrixAutoUpdate) return;
    g.matrix.identity();
    g.matrixAutoUpdate = true;
    g.matrixWorldNeedsUpdate = true;
    this.app.vp.requestRender();
  }
}
