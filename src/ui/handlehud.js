// Move/Copy's value boxes by its handle (0.8.0), shared since 0.107.0 with Extrude's and Press Pull's arrows and a free
// part's or member's handle: one box per dialog value input, placed by a point in the model and moving with it.
//
//   const hud = handleHud(app, fields, point)   fields: [{ expr, label, setExpr(expr) }] (the dialog's d.value inputs)
//   refreshHandleHud(hud)                        the boxes show their inputs' values again (not the one being typed in)
//   hud.label.set(point)                         moves it with the handle; hud.label.remove() takes it away
//
// Enter applies the typed value and selects it, Escape puts the value back, Tab goes round the boxes (applying), and
// leaving a box applies it. The typed words go through the input's own setExpr, so a box and its dialog row always agree.
import { h } from './dom.js';

/** The value boxes for `fields` by `point` (10 px right, 11 px up, as Move's always sat). -> { wrap, boxes, fields, label } */
export function handleHud(app, fields, point) {
  const wrap = h('div', { class: 'hud' });
  const boxes = fields.map((inp, i) => {
    const el = h('input', { value: inp.expr, spellcheck: 'false', title: inp.label, 'aria-label': inp.label });
    const apply = () => { if (el.value.trim() !== inp.expr) inp.setExpr(el.value.trim()); };
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); el.select(); }
      if (e.key === 'Escape') { e.preventDefault(); el.value = inp.expr; el.blur(); }
      if (e.key === 'Tab') { e.preventDefault(); apply(); const nx = boxes[(i + (e.shiftKey ? -1 : 1) + boxes.length) % boxes.length]; nx.focus(); nx.select(); }
    });
    el.addEventListener('blur', apply);
    return el;
  });
  wrap.append(...boxes);
  return { wrap, boxes, fields, label: app.vp.addLabel(wrap, point, { dx: 10, dy: -11 }) };
}

/** The boxes show their inputs' values again; the box being typed in keeps what is typed. */
export function refreshHandleHud(hud) {
  hud.fields.forEach((inp, i) => { const el = hud.boxes[i]; if (document.activeElement !== el) el.value = inp.expr; });
}
