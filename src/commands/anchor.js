// Anchor / Release Anchor: bodies that ride on another body, one way (0.8). When the body they ride on
// moves — Move/Copy or a machine axis — they move with it; moved on their own they move alone and stay anchored. A
// timeline feature ('anchor', `release: true` for Release Anchor), so the history keeps what rode on what, when.
import { FeatureCommand, inputError } from './feature.js';

const BODY_FILTER = new Set(['body', 'face']);

export class AnchorCmd extends FeatureCommand {
  async build(d, f) {
    const release = !!this.def.release;
    this.bodies = d.selection('bodies', 'Bodies', { filter: BODY_FILTER, multi: true, prompt: release ? 'Select bodies to release' : 'Select bodies to anchor' });
    if (!release) this.to = d.selection('to', 'Anchor To', { filter: BODY_FILTER, prompt: 'Select the body they ride on' });
    d.info(release
      ? 'They stop riding on the body they were anchored to: it moves without them from here on.'
      : 'When the body they ride on moves, they move with it. Moved on their own, they move alone.');
    if (f) {
      this.bodies.set((f.parts || []).map((b) => ({ kind: 'body', bodyId: b })));
      if (!release && f.to) this.to.set([{ kind: 'body', bodyId: f.to }]);
    } else {
      const pre = this.app.selection.filter((s) => s.kind === 'body');
      if (pre.length) this.bodies.set(pre);
    }
    // with the bodies in, the next click picks what they ride on
    if (!release && this.bodies.items.length && !this.to.items.length) d.activateSelection(this.to);
  }
  acceptPick(sel, it) {
    if (it.kind === 'face') { it.kind = 'body'; delete it.i; }
    return true;
  }
  /** What makes this anchor impossible (said at once in the dialog; OK keeps it open), or null. */
  problem() {
    if (this.def.release || !this.to.items.length) return null;
    const parts = new Set(this.bodies.items.map((i) => i.bodyId));
    const base = this.to.items[0].bodyId;
    if (parts.has(base)) return 'A body cannot ride on itself: pick a different body to anchor to';
    for (let p = this.app.anchorOf(base), n = 0; p && n < 10000; p = this.app.anchorOf(p), n++) {
      if (parts.has(p)) return 'That body already rides on one of these: release it first';
    }
    return null;
  }
  changed(id) {
    // a problem leaves with its cause (cleared here too: an unfinished dialog draws no preview that would clear it)
    if (this.dlg && !this.problem()) this.dlg.message('');
    super.changed(id);
  }
  docForm() {
    const parts = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    if (!parts.length) return null;
    if (this.def.release) return { id: this.editing?.id || '__preview', type: 'anchor', parts, to: null, release: true };
    if (!this.to.items.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    return { id: this.editing?.id || '__preview', type: 'anchor', parts, to: this.to.items[0].bodyId, release: false };
  }
  async fill(f) {
    const why = this.problem();
    if (why) throw inputError(why);
    f.parts = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.release = !!this.def.release;
    f.to = f.release ? null : this.to.items[0].bodyId;
  }
}
