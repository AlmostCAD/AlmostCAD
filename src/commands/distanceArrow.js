// A drag arrow with its value box (0.107.0, Extrude / Press Pull arrow): an ArrowManip on a face's or profile's
// middle that writes a dialog Distance input, and Move/Copy's own value box (src/ui/handlehud.js) by its tip that shows
// and takes the same number. FeatureCommand runs it through `manips` (pointer down / move / up, dispose).
//
//   new DistanceArrow(app, { input, origin, dir, k = 1, label, group })   input: the dialog's d.value; the arrow's value =
//     input.value * k; label: the box's name (default the input's); group: an array the arrows of one command share, so
//     one box shows at a time, by the arrow last touched (as Move/Copy's box moves to the handle touched)
//   .set(origin, dir)   moves it (not while dragged)        .sync()   the arrow and the box follow the input again
import { ArrowManip } from '../view/manipulators.js';
import { handleHud, refreshHandleHud } from '../ui/handlehud.js';

export class DistanceArrow {
  constructor(app, { input, origin, dir, k = 1, label = null, group = null }) {
    this.app = app; this.input = input; this.k = k;
    // the box's field: the input itself, under its own name when the dialog's row shares its label (SIDE TWO's Distance)
    this.field = label ? { get expr() { return input.expr; }, label, setExpr: (e) => input.setExpr(e) } : input;
    this.group = group;
    group?.push(this);
    this.arrow = new ArrowManip(app, {
      origin, dir, value: this.val(),
      onDrag: (v) => { this.input.setExpr(app.fmtLen(v / this.k)); this.showBox(); this.sync(true); },
    });
    this.hud = null;
  }
  val() { return this.input.ok ? this.input.value * this.k : 0; }
  get dragging() { return !!this.arrow.dragging; }
  get hover() { return this.arrow.hover; }
  showBox() {
    if (this.hud) return;
    for (const o of this.group || []) if (o !== this) o.hideBox();
    this.hud = handleHud(this.app, [this.field], this.arrow.tip());
  }
  hideBox() { this.hud?.label.remove(); this.hud = null; }
  /** Follow the input (and a new place); the box shows the input's text again. */
  set(origin, dir) { if (!this.arrow.dragging) this.arrow.set(this.val(), origin, dir); this.sync(); }
  sync(keepArrow = false) {
    if (!keepArrow && !this.arrow.dragging) this.arrow.set(this.val());
    if (this.hud) { refreshHandleHud(this.hud); this.hud.label.set(this.arrow.tip()); }
  }
  pointerDown(info) { const r = this.arrow.pointerDown(info); if (r) this.showBox(); return r; }
  pointerMove(info) { const r = this.arrow.pointerMove(info); if (r) this.showBox(); return r; }
  pointerUp(info) { return this.arrow.pointerUp(info); }
  dispose() {
    this.hideBox();
    this.arrow.dispose();
    const i = this.group ? this.group.indexOf(this) : -1;
    if (i >= 0) this.group.splice(i, 1);
  }
}
