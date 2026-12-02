// A slider and its value box, the family's way (the Appearance editor, Scene Settings, Selection Tools, and since 0.106.0
// BUILDING's Sheet Settings): a range (`.drange`) and a box (`.inp`) side by side in `.ap-slider`, both named for the screen
// reader. The row does the markup; what the slider and the box DO stays with the caller, through `on`.
//
//   const { el, range, box } = sliderRow({
//     label: 'Opacity', min: 0, max: 1, step: 0.01,
//     on: { slide: (range, box) => ..., release: (range, box) => ..., boxInput: (box, range) => ...,
//           boxChange: (box, range) => ..., boxKeydown: (e, box, range) => ..., boxBlur: (box, range) => ... },
//   });
//   dialog.custom(el, 'Opacity')            // or h('div', { class: 'drow' }, h('label', null, 'Opacity'), el)
//
// `box: false` is the slider alone (Select By Size's, under its own value box): `el` is the range itself.
import { h } from './dom.js';

/**
 * @param {object} o
 * @param {string} o.label     the aria-label of both controls
 * @param {number|string} [o.min=0] @param {number|string} [o.max=1] @param {number|string} [o.step=0.01]
 * @param {boolean} [o.box=true]  with a value box beside the slider
 * @param {string} [o.className]  more classes on the `.ap-slider` wrapper (Scene Settings' `ss-slider`)
 * @param {object} [o.on]      slide (range 'input'), release (range 'change'), boxInput, boxChange, boxKeydown, boxBlur
 * @returns {{ el: HTMLElement, range: HTMLInputElement, box: HTMLInputElement|null }}
 */
export function sliderRow({ label, min = 0, max = 1, step = 0.01, box: withBox = true, className = '', on = {} } = {}) {
  const range = h('input', { type: 'range', class: 'drange', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  if (on.slide) range.addEventListener('input', () => on.slide(range, box));
  if (on.release) range.addEventListener('change', () => on.release(range, box));
  let box = null;
  if (withBox) {
    box = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': label });
    if (on.boxInput) box.addEventListener('input', () => on.boxInput(box, range));
    if (on.boxChange) box.addEventListener('change', () => on.boxChange(box, range));
    if (on.boxKeydown) box.addEventListener('keydown', (e) => on.boxKeydown(e, box, range));
    if (on.boxBlur) box.addEventListener('blur', () => on.boxBlur(box, range));
  }
  const el = withBox ? h('div', { class: `ap-slider${className ? ` ${className}` : ''}` }, range, box) : range;
  return { el, range, box };
}
