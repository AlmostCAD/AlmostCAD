// JDuctCAM FLAT PATTERNS window: the shop's real blanks for one duct fitting (outline with every notch, seam and
// connector allowance, bend lines), straight from the local JDuctCAM — JDCAD never re-derives a shop number. DXF export.
import { h, modal, toast, iconEl } from './dom.js';
import { host } from '../io/host.js';
import { writeDXF, toCRLF } from '../io/dxf.js';
import { overkill, overkillWords } from '../io/overkill.js';
import { STANDARDS } from '../sheet/rules.js';
import { markPoint } from '../sheet/flat.js';
import { formatLength } from '../core/units.js';
import { jdStatus, jdBlank, jdLaunch } from '../duct/jductcam.js';
import { ductFittings } from '../duct/jductcam.js';

const frac = (v) => formatLength(v, { format: 'fractional', denom: 16 });

/** SVG drawing of one blank (y up), fitted to w x hpx. */
function blankSvg(b, w = 300, hpx = 180) {
  const pad = 10;
  const s = Math.min((w - 2 * pad) / Math.max(b.W, 1e-6), (hpx - 2 * pad) / Math.max(b.H, 1e-6));
  const X = (x) => (pad + x * s).toFixed(2), Y = (y) => (hpx - pad - y * s).toFixed(2);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hpx}`);
  svg.classList.add('df-svg');
  const outline = document.createElementNS(ns, 'path');
  outline.setAttribute('d', `${b.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0])} ${Y(p[1])}`).join(' ')} Z`);
  outline.classList.add('df-outline');
  svg.append(outline);
  for (const l of b.bends || []) {
    const ln = document.createElementNS(ns, 'line');
    ln.setAttribute('x1', X(l[0])); ln.setAttribute('y1', Y(l[1])); ln.setAttribute('x2', X(l[2])); ln.setAttribute('y2', Y(l[3]));
    ln.classList.add('df-bend');
    svg.append(ln);
  }
  return svg;
}

/**
 * DXF of the blanks laid out left to right 1" apart, on the layer convention AlmostCAM shares (standards.json dxf.layers):
 * outlines OUTER_PROFILES, folds BEND_UP (AlmostCAM's duct folds all break the one way), each piece's name and size on
 * TEXT, and its name etched inside it on ETCH when the standard's part mark is on (opts.mark overrides). Cleaned up
 * first (src/io/overkill.js): {text, report} from blanksToDXFReport, the text from blanksToDXF.
 */
export function blanksToDXFReport(blanks, { gap = 1, mark } = {}) {
  const std = STANDARDS.dxf;
  const L = std.layers;
  const markOn = mark ?? !!std.etch?.partMark;
  const hgt = Number(std.etch?.markHeight) > 0 ? Number(std.etch.markHeight) : 0.25;
  const ents = [];
  let x0 = 0;
  blanks.forEach((b, i) => {
    const pts = b.pts.map((p) => [p[0] + x0, p[1]]);
    ents.push({ type: 'POLYLINE', layer: L.outer.name, contour: `piece${i}`, pts, closed: true });
    for (const l of b.bends || []) ents.push({ type: 'LINE', layer: L.bendUp.name, a: [l[0] + x0, l[1]], b: [l[2] + x0, l[3]] });
    ents.push({ type: 'TEXT', layer: L.text.name, p: [x0, -0.6], h: 0.25, text: `${b.name} ${b.W.toFixed(3)} x ${b.H.toFixed(3)}` });
    if (markOn && b.name) { const p = markPoint(pts); ents.push({ type: 'TEXT', layer: L.etch.name, p: [p[0], p[1] - hgt / 2], h: hgt, text: String(b.name), align: 'center' }); }
    x0 += b.W + gap;
  });
  const clean = overkill(ents, { tol: Number(std.overkillTol) || undefined });
  const layers = ['outer', 'bendUp', 'etch', 'text'].map((k) => ({ name: L[k].name, color: L[k].color ?? 7, linetype: L[k].linetype }));
  return { text: toCRLF(writeDXF({ units: 'in', version: 'R12', layers, entities: clean.entities })), report: clean.report };
}
export function blanksToDXF(blanks, opts = {}) { return blanksToDXFReport(blanks, opts).text; }

/** Open the flat patterns of a duct body (bodyId) as JDuctCAM cuts them. */
export async function openDuctFlats(app, bodyId) {
  const row = ductFittings(app).find((r) => r.bodyId === bodyId);
  if (!row) { toast('Select a duct fitting first', 'info'); return null; }
  if (!row.item) { toast(`${row.name}: ${row.error}`, 'error'); return null; }
  const body = h('div', { class: 'duct-flats' });
  const status = h('div', { class: 'df-status' });
  const grid = h('div', { class: 'df-grid' });
  const notes = h('div', { class: 'df-notes' });
  body.append(status, grid, notes);
  let blanks = null;

  const load = async () => {
    status.innerHTML = '';
    grid.innerHTML = '';
    notes.innerHTML = '';
    status.append(h('span', { class: 'jd-dot busy' }), h('span', null, 'Asking AlmostCAM…'));
    const st = await jdStatus(app);
    if (!st.running) {
      status.innerHTML = '';
      status.append(h('span', { class: 'jd-dot off' }), h('span', null, 'AlmostCAM is not running on this PC. '),
        h('button', { class: 'btn small', onclick: async () => {
          try { await jdLaunch(app); load(); } catch (e) { toast(e.message, 'error', 6000); }
        } }, iconEl('send-jductcam'), 'Start AlmostCAM'));
      notes.append(h('div', { class: 'df-note' }, 'The flat patterns come from AlmostCAM so every notch, seam and connector allowance is your shop\'s own number.'));
      return;
    }
    if (st.supported.length && !st.supported.includes(row.item.type)) {
      status.innerHTML = '';
      status.append(h('span', { class: 'jd-dot warn' }), h('span', null, `AlmostCAM ${st.version} does not cut "${row.item.type}" yet.`));
      return;
    }
    try {
      const r = await jdBlank(app, row.item);
      blanks = r.blanks || [];
      status.innerHTML = '';
      status.append(h('span', { class: 'jd-dot on' }), h('span', null, `AlmostCAM ${st.version}`),
        h('span', { class: 'df-sub' }, ` · ${blanks.length} piece${blanks.length === 1 ? '' : 's'} · ${row.item.gauge} ga ${row.item.gauge_table.toLowerCase()}`));
      for (const b of blanks) {
        grid.append(h('div', { class: 'df-card' },
          h('div', { class: 'df-name' }, b.name),
          blankSvg(b),
          h('div', { class: 'df-size' }, `${b.W.toFixed(3)} × ${b.H.toFixed(3)}`, h('span', { class: 'df-frac' }, `  (${frac(b.W)} × ${frac(b.H)})`)),
          h('div', { class: 'df-sub' }, `${(b.bends || []).length} bend line${(b.bends || []).length === 1 ? '' : 's'}`)));
      }
      for (const w of r.warnings || []) notes.append(h('div', { class: 'fc-warn' }, iconEl('warning'), h('span', null, w)));
    } catch (e) {
      status.innerHTML = '';
      status.append(h('span', { class: 'jd-dot warn' }), h('span', null, `AlmostCAM: ${e.message}`));
    }
  };

  const m = modal({
    title: `FLAT PATTERNS – ${row.name} (${row.label})`, key: 'modal:DUCT FLAT PATTERNS', body, width: 980, cls: 'duct-flats-modal',
    buttons: [
      { label: 'Refresh', action: () => { load(); return false; } },
      {
        label: 'Export DXF…',
        action: async () => {
          if (!blanks?.length) { toast('No blanks to export yet', 'info'); return false; }
          try {
            const { text, report } = blanksToDXFReport(blanks);
            const path = await host.exportFile({ defaultName: `${row.name} blanks.dxf`, data: text, filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }] });
            const words = overkillWords(report, frac);
            if (path) toast(`Blanks DXF saved: ${path}${words ? `. ${words}` : ''}`, report.shared.length ? 'warn' : 'ok', words ? 6000 : undefined);
          } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
          return false;
        },
      },
      { label: 'Close', primary: true },
    ],
  });
  m.el.parentElement.classList.add('nonmodal');
  await load();
  return { close: m.close, el: m.el, blanks: () => blanks };
}
