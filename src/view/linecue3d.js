// linecue3d.js - src/core/linecue.js's cue for a line being drawn, in the 3D canvas: DESIGN's sketches, TAKEOFF and BUILDING
// (0.108.0). The lines are the viewport's fat lines (real pixel widths; the run-on dashed in the axis colour), the symbol is the
// sketch's own constraint chip (`.cglyph` with the c-horizontal / c-vertical / c-perpendicular / c-parallel icon), and the
// length and angle are words on the dimension and the arc (`.dimlbl`) unless the tool puts its own value boxes there (cueAt).
//
//   const shown = addCue3d(vp, group, cue, to3, { ink: 0x9aa9b8, unitsPerPx, words: { length: '3\'-6"', angle: '90°' } })
//   shown.remove()                              the symbol's and the words' labels (the lines go with the group)
//   cueAt(vp, to3, cue) -> { length: { x, y } | null, angle: { x, y } | null }   where value boxes go, in canvas pixels
import { CUE_PX, GLYPH_ICONS } from '../core/linecue.js';
import { h, iconEl } from '../ui/dom.js';

const hex = (c) => (typeof c === 'number' ? c : parseInt(String(c).replace('#', ''), 16));

/**
 * Draws a cue into `group` (cleared by its owner). `to3([x, y])` gives the 3D point ([x, y, z] or a THREE.Vector3) of a point in
 * the cue's frame; `unitsPerPx` is the frame's units per screen pixel (the dashes); `ink` the colour of the neutral lines (the
 * arc, the reference, the extension and dimension lines); `words` the length and angle as words on the dimension and the arc
 * (a tool with value boxes puts them there itself, at cueAt).
 */
export function addCue3d(vp, group, cue, to3, { ink = 0x9aa9b8, unitsPerPx = 1, words = null, renderOrder = 9 } = {}) {
  const v3 = (p) => { const q = to3(p); return Array.isArray(q) ? q : [q.x, q.y, q.z]; };
  for (const l of cue.lines) {
    const pos = [];
    for (let i = 0; i + 1 < l.pts.length; i++) pos.push(...v3(l.pts[i]), ...v3(l.pts[i + 1]));
    if (!pos.length) continue;
    const dashed = !!l.dash;
    const obj = vp.fatLines(pos, hex(l.color || ink), l.role === 'run' ? 1.4 : 1, {
      dashed, dashSize: CUE_PX.dash * unitsPerPx, gapSize: CUE_PX.gap * unitsPerPx, depthTest: false, renderOrder,
    });
    obj.userData.noPick = true;
    group.add(obj);
  }
  const labels = [];
  if (cue.glyph) {
    const el = h('div', { class: 'cglyph cue-glyph', title: cue.glyph.kind[0].toUpperCase() + cue.glyph.kind.slice(1), 'data-kind': cue.glyph.kind }, iconEl(GLYPH_ICONS[cue.glyph.kind]));
    el.style.pointerEvents = 'none';
    labels.push(vp.addLabel(el, v3(cue.glyph.at)));
  }
  if (words?.length && cue.length) labels.push(vp.addLabel(h('div', { class: 'dimlbl cue-word', 'data-role': 'length' }, words.length), v3(cue.length.at)));
  if (words?.angle && cue.angle) labels.push(vp.addLabel(h('div', { class: 'dimlbl cue-word', 'data-role': 'angle' }, words.angle), v3(cue.angle.at)));
  for (const l of labels) l.rec.el.style.pointerEvents = 'none';
  vp.requestRender();
  return { labels, remove() { for (const l of labels) l.remove(); labels.length = 0; } };
}

/** Where a tool's value boxes go: the length's on the dimension's middle, the angle's on the arc's (canvas pixels), or null. */
export function cueAt(vp, to3, cue) {
  const at = (p) => {
    if (!p) return null;
    const q = to3(p);
    const s = vp.toScreen(Array.isArray(q) ? q : [q.x, q.y, q.z]);
    return s.z > 1 || s.z < -1 ? null : { x: s.x, y: s.y };
  };
  return { length: at(cue.length?.at), angle: at(cue.angle?.at) };
}
