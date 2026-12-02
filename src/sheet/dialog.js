// Open Sheet's window and the way to it (shared by TAKEOFF's Open Sheet / Open Background Sheet and, since 0.106.0,
// BUILDING's Open Sheet): pick a PDF, read it as a set, ask which page (the pages as pictures) and the scale.
//
//   const got = await pickSheetFile({ fmt: app.fmtLen..short, dialog: (set, file) => ({ page, sheetName, ptPerFt, ... }) });
//   got -> { file: { name, path, bytes }, choice: { page, ptPerFt }, pages } | null (cancelled, or the file is no PDF)
import { h, toast, modal } from '../ui/dom.js';
import { host } from '../io/host.js';
import { sheetSet } from './underlay.js';
import { scaleWords, SCALES } from './calib.js';

/**
 * Open Sheet's questions: which page (a set: its pages as pictures to pick from, drawn as they come into sight; the
 * takeoff's own page picked from the start when it names one, else nothing is and Open waits for a pick), and the
 * scale when the takeoff does not say. set = sheetSet(): { pages, paper(w, h), draw(n, canvas) }. -> { page, ptPerFt } | null
 */
export function sheetDialog({ name, set, page, sheetName = '', ptPerFt, len, title = 'OPEN SHEET', hint = null, scaleAt = null }) {
  return new Promise((resolve) => {
    let result = null;
    let picked = page || null;
    const pages = set.pages;
    const many = pages.length > 1;
    const known = ptPerFt && !SCALES.some(([v]) => Math.abs(v - ptPerFt) < 1e-6);
    const scaleSel = h('select', { class: 'inp' }, SCALES.map(([v, w]) => h('option', { value: String(v) }, w)));
    // (scaleAt: the scale the list starts on - a background sheet starts on the takeoff's sheet's)
    scaleSel.value = String(ptPerFt && !known ? ptPerFt : SCALES.some(([v]) => Math.abs(v - scaleAt) < 1e-6) ? scaleAt : 9);
    // the pages as pictures (a picture keeps its page's shape inside PIC x PIC)
    const PIC = 120;
    const cards = [];
    const grid = many ? h('div', { class: 'tk-pages' }) : null;
    let openBtn = null;
    const pick = (n) => {
      picked = n;
      for (const c of cards) c.el.classList.toggle('picked', c.n === n);
      if (openBtn) openBtn.disabled = !picked;
    };
    // the pages in sight are drawn one at a time: the picked one first, then the nearest to it (none picked: from the
    // top); a page scrolled out of sight before its turn waits until it comes back
    const inSight = new Set();
    let busy = false, closed = false;
    const pump = async () => {
      if (busy) return;
      busy = true;
      try {
        while (!closed) {
          const near = (c) => (picked ? Math.abs(c.n - picked) : c.n);
          const next = [...inSight].filter((c) => !c.drawn).sort((a, b) => near(a) - near(b) || a.n - b.n)[0];
          if (!next) break;
          next.drawn = true;
          if (await set.draw(next.n, next.canvas).catch(() => false)) next.el.dataset.drawn = '1';
          else if (!closed) {
            // a page that could not be drawn keeps its blank paper and is tried again when it next comes into sight
            // (the PDF itself is read again when it opens)
            next.drawn = false;
            inSight.delete(next);
          }
        }
      } finally { busy = false; }
    };
    pages.forEach((p, i) => {
      if (!many) return;
      const n = i + 1;
      const turned = (p.rotate || 0) % 180 !== 0;
      const pw = turned ? p.h : p.w, ph = turned ? p.w : p.h;
      const k = Math.min(PIC / pw, PIC / ph);
      const c = { n, w: Math.max(1, Math.round(pw * k)), h: Math.max(1, Math.round(ph * k)), drawn: false };
      c.canvas = set.paper(c.w, c.h);
      c.pic = h('div', { class: 'tk-page-pic' }, c.canvas);
      c.el = h('div', { class: 'tk-page', dataset: { page: String(n) }, title: `Page ${n} · ${len(pw / 72)} × ${len(ph / 72)}${p.rotate ? ` (shown turned ${p.rotate}°, as PDF viewers show it; under the takeoff it lies as drawn)` : ''}` },
        c.pic, h('div', { class: 'tk-page-cap' }, n === page && sheetName ? `Page ${n} · ${sheetName}` : `Page ${n}`));
      // a card picked at the edge of the grid scrolls whole into sight
      c.el.onclick = () => { pick(n); c.el.scrollIntoView({ block: 'nearest' }); };
      c.el.ondblclick = () => { pick(n); openBtn?.click(); };
      cards.push(c);
      grid.append(c.el);
    });
    const rows = [
      h('div', { class: 'drow' }, h('label', null, 'File'), h('span', { class: 'tk-file' }, name)),
      many ? h('div', { class: 'drow tk-pages-row' }, h('label', null, 'Page'), grid) : null,
      known ? h('div', { class: 'drow' }, h('label', null, 'Scale'), h('span', null, `From the takeoff: ${scaleWords(ptPerFt)}`))
        : h('div', { class: 'drow' }, h('label', null, 'Scale'), scaleSel),
      h('div', { class: 'sl-hint' }, hint || (many
        ? 'Pick the page with the plan the takeoff was read from (double-click opens it). One page is kept with the design; if it does not sit right under the takeoff, SHEETS > Line Up the Sheet puts two of its points where they belong.'
        : 'One page is kept with the design. If the sheet does not sit right under the takeoff, SHEETS > Line Up the Sheet puts two of its points where they belong.')),
    ].filter(Boolean);
    let io = null;
    const dlg = modal({
      // the set's window (pictures to pick from) keeps its own place and size, apart from a one-page sheet's
      title, key: many ? `modal:${title} (pages)` : undefined, width: many ? 600 : 440, body: h('div', { class: 'tk-dlg' }, ...rows),
      buttons: [
        { label: 'Open', primary: true, action: () => { if (!picked) return false; result = { page: picked, ptPerFt: known ? ptPerFt : +scaleSel.value }; } },
        { label: 'Cancel' },
      ],
      onClose: () => { closed = true; io?.disconnect(); resolve(result); },
    });
    openBtn = dlg.el.querySelector('.modal-foot .btn.primary');
    pick(picked);
    if (many) {
      // the picked page in sight first, then the pictures drawn as their cards come into sight
      if (picked) cards[picked - 1].el.scrollIntoView({ block: 'center' });
      io = new IntersectionObserver((entries) => {
        for (const en of entries) {
          const c = cards[+en.target.dataset.page - 1];
          if (en.isIntersecting) inSight.add(c); else inSight.delete(c);
        }
        pump();
      }, { root: grid, rootMargin: '300px' });
      requestAnimationFrame(() => { for (const c of cards) io.observe(c.el); });
    }
  });
}


/**
 * Open Sheet…: the PDF file asked for, read, and its page and scale asked in sheetDialog. `dialog(set, file)` answers
 * the dialog's own words ({ page, sheetName, ptPerFt, scaleAt, title, hint }; the pages are `set.pages`) and may throw.
 */
export async function pickSheetFile({ fmt, dialog }) {
  const f = await host.importFile({ filters: [{ name: 'PDF (*.pdf)', extensions: ['pdf'] }], binary: true });
  if (!f?.bytes) return null;
  let set;
  const reading = setTimeout(() => toast(`Reading ${f.name}…`, 'info', 3000), 400);
  try { set = await sheetSet(f.bytes); } catch (e) { toast(`${f.name} could not be read as a PDF: ${e.message}`, 'error', 5000); return null; } finally { clearTimeout(reading); }
  let choice;
  try {
    choice = await sheetDialog({ name: f.name, set, len: fmt, ...dialog(set, f) });
  } finally {
    set.close();
  }
  return choice ? { file: f, choice, pages: set.pages } : null;
}
