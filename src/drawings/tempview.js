// DRAWING's Temporary Hide/Isolate and Thin Lines (0.75.0, update C2): the sunglasses for the sheet's duct plans -
// what is picked of a plan (its duct pieces, air devices, boxes and units; a duct label stands for the Duct Tags) hidden
// or isolated by element, category or system on the sheet shown (temphide.js holds the rules), a cyan frame round its
// duct plans while it is on; and Thin Lines, every line of the sheet one pixel wide on screen.
// Neither is saved with the drawing, printed or exported.
//
//   pickedForTemp(ws) -> { elems, cats, sys, n } what is picked, as temphide.js's applyTemp takes it
//   tempApply(ws, how) -> how: 'hideElem' | 'isoElem' | 'hideCat' | 'isoCat' | 'hideSys' | 'isoSys' | 'hideBg' | 'reset'
//   setThin(ws, on) -> Thin Lines on or off
//   tempMarkup(ws) -> the overlay's frames (none with nothing hidden)
import { toast } from '../ui/dom.js';
import { applyTemp, tempOn, elemOf, catOf } from './temphide.js';
import { modelPieceIds } from '../takeoff/cuts.js';
import { sameRef } from '../takeoff/edit.js';

const PPI = 96;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
// The frame round a view with something temporarily hidden: cyan (a deeper one, to read on white paper)
const TEMP_CYAN = '#00a3cc';

/** What is picked of the duct plans on the sheet (see the header). */
export function pickedForTemp(w) {
  const out = { elems: [], cats: [], sys: [], n: 0 };
  const mod = w.ductMod?.();
  const P = w.engine.planOfTakeoff();
  if (mod?.picks.length && P) {
    const ids = modelPieceIds(P.model);
    const T = w.ductTargets() || [];
    for (const p of mod.picks) {
      // (a whole duct line picked: each of its pieces)
      const whole = !p.ref || p.ref.kind === 'line';
      for (const t of T) {
        if (t.key !== p.key || !(whole || sameRef(t.ref, p.ref))) continue;
        out.elems.push(elemOf(t.item, ids));
        out.cats.push(catOf(t.item.kind));
        if (t.item.sys) out.sys.push(t.item.sys);
        out.n++;
      }
    }
  }
  // a duct label picked: the Duct Tags, and the label itself as an element
  for (const id of w.sel) {
    const it = w.item(id);
    if (it?.kind !== 'plabel') continue;
    out.cats.push('labels');
    out.elems.push(`l:${it.labelId}`);
    out.n++;
  }
  return out;
}

/** Hide or isolate what is picked on the sheet shown, or reset it (see the header). */
export function tempApply(w, how) {
  const sh = w.sheet;
  if (!sh) return false;
  const was = w.temps.get(sh.id) || null;
  if (how === 'reset') {
    if (!tempOn(was)) { toast('Nothing is hidden on this sheet', 'info', 2000); return false; }
    w.temps.delete(sh.id);
  } else if (how === 'hideBg') {
    w.temps.set(sh.id, applyTemp(was, 'hideCat', { cats: ['background'] }));
  } else {
    const sel = pickedForTemp(w);
    if (!sel.n) { toast('Pick duct, an air device, a box or a duct label on the plan first', 'info', 2500); return false; }
    if (/Sys$/.test(how) && !sel.sys.length) { toast(sel.elems.length ? 'What is picked has no system: pick duct, an air device or a box' : 'What is picked has no system', 'info', 2500); return false; }
    w.temps.set(sh.id, applyTemp(was, how, sel));
    // (what is hidden is picked no more; what is isolated stays picked)
    if (/^hide/.test(how)) {
      w.clearDuctPicks?.();
      if (w.sel.size) { w.sel.clear(); w.render(); }
    }
  }
  w.refresh({ recompute: true });
  w.renderNavTemp?.();
  w.app.refreshToolbarState?.();
  return true;
}

/** Thin Lines: every line one pixel wide on screen, whatever its weight. */
export function setThin(w, on) {
  w.thin = !!on;
  w.paperEl.classList.toggle('thin', w.thin);
  w.renderNavTemp?.();
  w.app.refreshToolbarState?.();
}

/** The frames round the sheet's duct plans with something hidden or isolated, and the words written there. */
export function tempMarkup(w) {
  const sh = w.sheet;
  if (!sh || !tempOn(w.temps.get(sh.id))) return '';
  const k = 1 / (PPI * w.zoom);
  let s = '';
  for (const v of sh.views) {
    if (v.type !== 'plan') continue;
    const d = w.viewData?.get(v.id), X = w.xfs.get(v.id);
    if (!d?.plan || !Array.isArray(d.bbox) || !X) continue;
    const b = d.bbox;
    const c = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map((p) => X.P(p));
    const x0 = Math.min(...c.map((p) => p[0])), x1 = Math.max(...c.map((p) => p[0]));
    const y0 = Math.min(...c.map((p) => p[1])), y1 = Math.max(...c.map((p) => p[1]));
    s += `<rect x="${f4(x0)}" y="${f4(y0)}" width="${f4(x1 - x0)}" height="${f4(y1 - y0)}" fill="none" stroke="${TEMP_CYAN}" stroke-width="${f4(3 * k)}"/>`
      + `<text x="${f4(x0 + 8 * k)}" y="${f4(y0 + 18 * k)}" font-size="${f4(12 * k)}" font-weight="bold" font-family="Arial, Helvetica, sans-serif" fill="${TEMP_CYAN}">Temporary Hide/Isolate</text>`;
  }
  return s;
}
