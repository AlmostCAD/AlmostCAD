// DRAWING's Changes from the Contract Drawings on the sheet (0.76.0, update C3): contractchanges.js's list in a panel over
// the sheet, as the Shop Drawing Check's is (checkpanel.js, shop/panel.js) - the changes first, numbered as the letter and
// the sheet's table number them, then the reading fixes left out. A row goes to its sheet and spot and picks what it is
// about (TAKEOFF's PROPERTIES opens on the sheet); under the list the row picked takes its reason and can be marked a
// change or not (one undo step each, saved with the drawing: drawing.changes = { why: { key: words }, is: { key: bool } }).
// Copy List and Save CSV… give the list for a submittal letter or an RFI; Place Table puts the sheet's table (kind
// 'changes'). A blue delta marks each change of the sheet shown while the panel is open (never printed).
//
//   new ChangesList(ws): run({ show, quiet }), goTo(row | null), markup(), soon(), hide(), get shown
//   changesOf(ws, dw) -> { read: bool, out: contractChanges() } what the panel and the sheet's table read (cached)
import { h, toast } from '../ui/dom.js';
import { shopPanel, section, hint, button, checkRows, runSection, fill } from '../shop/panel.js';
import { host } from '../io/host.js';
import { COLORS } from '../view/viewport.js';
import { contractChanges, whereOn, changesText, changesCsv } from './contractchanges.js';
import { ftInches } from './draftinput.js';

const PPI = 96;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const BLUE = `#${COLORS.selFace.toString(16).padStart(6, '0')}`;
const HALO = '#ffffff';
// how much of the plan a row shows round its spot (real inches across), as the check's rows
const SPAN_IN = 18 * 12;

/** The takeoff's reading of the contract drawings (job.js shape), parsed once for its asset. */
function readOf(w) {
  const key = w.app.doc?.data?.takeoff?.read || null;
  if (!key) return null;
  if (w._readKey !== key) {
    w._readKey = key;
    w._readJob = w.app.takeoffWs?.engineRead?.() || null;
  }
  return w._readJob;
}

/** What the list and the sheet's table read: the reading against the takeoff now, with the drawing's own marks. */
export function changesOf(w, dw = w.drawing) {
  const P = w.engine.planOfTakeoff();
  const read = P ? readOf(w) : null;
  if (!P || !read) return { read: !!read, takeoff: !!P, out: { rows: [], changes: 0, fixes: 0 } };
  const sig = `${P.sig}|${w._readKey}|${JSON.stringify(dw?.changes || null)}`;
  if (w._changesSig !== sig) {
    w._changesSig = sig;
    w._changesOut = contractChanges(read, P.job, { marks: dw?.changes?.is || {}, why: dw?.changes?.why || {}, fmt: ftInches });
  }
  return { read: true, takeoff: true, out: w._changesOut };
}

export class ChangesList {
  constructor(ws) {
    this.w = ws;
    this.app = ws.app;
    this.panel = null;
    this.rows = [];
    this.picked = null;
    this.ran = false;
    this.sig = '';
  }

  get shown() { return !!this.panel?.shown; }

  ensure() {
    if (!this.panel) this.panel = shopPanel(this.app, { id: 'dw-changes', title: 'CHANGES FROM CONTRACT DRAWINGS', key: 'dw-changes', minW: 320, minH: 260, onClose: () => { this.picked = null; this.w.renderOverlay(); } });
    return this.panel;
  }

  hide() { this.panel?.hide(); }

  signature() {
    const P = this.w.engine.planOfTakeoff(), dw = this.w.drawing;
    const plans = (dw?.sheets || []).map((s) => [s.id, s.views.filter((v) => v.type === 'plan')]);
    return `${P?.sig || ''}|${this.app.doc?.data?.takeoff?.read || ''}|${JSON.stringify(dw?.changes || null)}|${JSON.stringify(plans)}`;
  }

  /** Every duct plan's reach (plan inches) on each sheet, as the check's rows find their spot. */
  async sheets() {
    const w = this.w, dw = w.drawing;
    const out = [];
    for (const sh of dw?.sheets || []) {
      const views = [];
      for (const v of sh.views) {
        if (v.type !== 'plan') continue;
        const d = await w.engine.compute(dw, sh, v);
        if (d?.plan && Array.isArray(d.bbox)) views.push({ id: v.id, box: d.bbox });
      }
      out.push({ id: sh.id, name: sh.title?.dwgNo || sh.name || '', views });
    }
    return out;
  }

  /** List the changes and show them (the panel opened). */
  async run({ show = true, quiet = false } = {}) {
    const p = this.ensure();
    if (show) p.show();
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      this.sig = this.signature();
      const c = changesOf(this.w);
      this.state = c;
      const sheets = c.read ? await this.sheets() : [];
      this.names = new Map(sheets.map((s) => [s.id, s.name]));
      this.rows = c.out.rows.map((r) => ({ ...r, ...(whereOn(sheets, r.at) || { sheet: null, view: null }) }));
      this.ran = true;
      if (this.picked && !this.rows.some((r) => r.key === this.picked)) this.picked = null;
      if (!quiet && c.read) toast(c.out.changes ? `${c.out.changes} change${c.out.changes === 1 ? '' : 's'} from the contract drawings` : 'No changes from the contract drawings', 'info', 2500);
    } catch (e) {
      console.error(e);
      toast(`The list could not be made: ${e?.message || e}`, 'error', 5000);
    } finally { this.busy = false; }
    this.render();
    this.w.renderOverlay();
    if (this.again) { this.again = false; this.soon(); }
  }

  /** After an edit, while the panel is open: listed again once the sheet has settled, when what it reads changed. */
  soon() {
    if (!this.shown || !this.ran) return;
    clearTimeout(this._soon);
    this._soon = setTimeout(async () => {
      if (!this.shown || !this.w.active) return;
      await (this.w._refreshing || null);
      if (this.signature() !== this.sig) this.run({ show: false, quiet: true });
    }, 250);
  }

  render() {
    const p = this.ensure();
    const w = this.w;
    const st = this.state || changesOf(w);
    if (!st.takeoff) { fill(p.body, hint('The list reads the design\'s takeoff: open it in TAKEOFF first.')); return; }
    if (!st.read) {
      fill(p.body,
        hint('This takeoff has no reading of the contract drawings to compare with: it was opened before AlmostCAD kept what AlmostTakeoff read. Open the takeoff file AlmostTakeoff wrote (.json) and it is kept from then on.'),
        runSection(h('div', { class: 'btn-row' },
          button('Open the Takeoff File…', 'open', async () => { if (await this.app.takeoffWs?.keepEngineRead?.()) this.run({ quiet: true }); }, false, 'The takeoff file AlmostTakeoff wrote, to compare your takeoff with (one undo step)', { primary: true }))));
      return;
    }
    const many = (w.drawing?.sheets || []).length > 1;
    const words = (r, no) => `${no ? `${no}. ` : ''}${r.item}: ${r.what}${r.why ? ` (${r.why})` : ''}${many && r.sheet && this.names.get(r.sheet) ? ` · ${this.names.get(r.sheet)}` : ''}${r.sheet ? '' : ' · on no sheet'}`;
    let n = 0;
    const changes = this.rows.filter((r) => r.change).map((r) => ({ key: r.key, sev: 'info', text: words(r, ++n) }));
    const fixes = this.rows.filter((r) => !r.change).map((r) => ({ key: r.key, sev: 'info', text: words(r) }));
    const pick = (c) => this.goTo(c ? this.rows.find((r) => r.key === c.key) : null);
    const pr = this.rows.find((r) => r.key === this.picked);
    const detail = pr ? this.detail(pr) : null;
    const counts = h('div', { class: 'tk-counts' }, h('span', null, this.rows.length
      ? `${changes.length} change${changes.length === 1 ? '' : 's'}${fixes.length ? ` · ${fixes.length} reading fix${fixes.length === 1 ? '' : 'es'} left out` : ''}`
      : 'No changes from the contract drawings'));
    const secA = section('CHANGES', changes.length ? checkRows(changes, { onPick: pick, selected: this.picked }).el : hint('None: the takeoff is as AlmostTakeoff read the contract drawings, apart from what is left out below.'), pr?.change ? detail : null);
    secA.classList.add('tk-list');
    const secB = fixes.length ? section('LEFT OUT: READING FIXES', checkRows(fixes, { onPick: pick, selected: this.picked }).el, pr && !pr.change ? detail : null) : null;
    secB?.classList.add('tk-list');
    fill(p.body, counts, secA, secB,
      runSection(h('div', { class: 'btn-row' },
        button('Copy List', 'copy', () => this.copy(), !changes.length, 'The numbered list, with the reasons, for your submittal letter or an RFI', { primary: true }),
        button('Save CSV…', 'export', () => this.saveCsv(), !changes.length, 'The list as a CSV file (No., Item, Change, Reason)'),
        button('Place Table', 'dw-changes-table', () => this.app.runCommand('dw.changesTable'), false, 'The list as a table on this sheet: CHANGES FROM THE CONTRACT DRAWINGS'))));
    p.body.querySelector('.sp-check.sel')?.scrollIntoView({ block: 'nearest' });
  }

  /** Under the row picked: what it is, its reason (a change's), and the button that turns it into the other kind. */
  detail(r) {
    const el = h('div', { class: 'dw-chg-detail' }, hint(r.sub || r.what));
    if (r.change) {
      const inp = h('input', { class: 'inp dw-chg-why', value: r.why || '', placeholder: 'Why it changed (for the letter)', spellcheck: 'true', maxlength: 160, 'aria-label': 'Why it changed' });
      inp.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') inp.blur(); });
      inp.addEventListener('change', () => this.setWhy(r, inp.value));
      el.append(h('div', { class: 'drow' }, h('label', null, 'Reason'), inp));
    }
    el.append(h('div', { class: 'btn-row' }, r.change
      ? button('Not a Change', 'close', () => this.mark(r, false), false, 'Leave it out of the list and the table: an edit that put right what AlmostTakeoff misread')
      : button('It Is a Change', 'check', () => this.mark(r, true), false, 'Put it in the list and the table: the shop changed it from the contract drawings')));
    return el;
  }

  /** A row's reason (one undo step; empty words take it off). */
  async setWhy(r, text) {
    const v = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if ((r.why || '') === v) return;
    await this.w.edit(v ? `Reason for ${r.item}` : `No reason for ${r.item}`, (dw) => {
      const c = (dw.changes ||= {});
      c.why ||= {};
      if (v) c.why[r.key] = v; else delete c.why[r.key];
    }, { recompute: false });
    this.run({ show: false, quiet: true });
  }

  /** A row marked a change or not (one undo step; what the list would say anyway is no mark). */
  async mark(r, change) {
    await this.w.edit(change ? `${r.item} is a change` : `${r.item} is not a change`, (dw) => {
      const c = (dw.changes ||= {});
      c.is ||= {};
      if (change === r.auto) delete c.is[r.key]; else c.is[r.key] = change;
    }, { recompute: false });
    await this.run({ show: false, quiet: true });
  }

  async copy() {
    const t = changesText(this.rows);
    try {
      await navigator.clipboard.writeText(t);
      toast(`The list is copied (${this.rows.filter((r) => r.change).length} change${this.rows.filter((r) => r.change).length === 1 ? '' : 's'}): paste it into your letter`, 'ok', 2500);
    } catch { toast(t, 'info', 6000); }
  }

  async saveCsv() {
    const stem = (this.app.takeoffWs?.fileStem?.() || 'Takeoff');
    try {
      const path = await host.exportFile({ defaultName: `${stem} changes from the contract drawings.csv`, data: changesCsv(this.rows), filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Saved: ${path}`, 'ok', 3500);
    } catch (e) { toast(`Save failed: ${e.message}`, 'error'); }
  }

  /** A row: to its sheet, its spot in the middle, what it is about picked (null lets go). */
  async goTo(r) {
    const w = this.w;
    if (!r) { this.picked = null; this.render(); w.renderOverlay(); return; }
    this.picked = r.key;
    this.render();
    if (!r.sheet) { toast(`${r.item} is on no duct plan of this drawing`, 'info', 2500); w.renderOverlay(); return; }
    const i = (w.drawing?.sheets || []).findIndex((s) => s.id === r.sheet);
    if (i >= 0 && i !== w.sheetIdx) await w.setSheet(i, { fit: false });
    const X = r.view ? w.xfs.get(r.view) : null;
    if (X && r.at) w.zoomToPaper(X.P(r.at), Math.max(1.5, SPAN_IN * (X.s || 1 / 48)));
    const mod = w.ductMod();
    if (mod) {
      if (w.sel.size) { w.sel.clear(); w.render(); }
      // (a duct, box or device taken out: nothing to pick, the spot it was at shown)
      mod.setPicks(r.items?.length ? mod.levelPicks({ key: r.items[0], ref: null }, 1) : []);
    }
    w.renderOverlay();
  }

  /** The overlay: a delta at each change of the sheet shown (the picked one larger), while the panel is open. */
  markup() {
    const w = this.w;
    if (!this.shown || !this.ran || !w.sheet) return '';
    const k = 1 / (PPI * w.zoom);
    let s = '';
    for (const r of this.rows) {
      if (!r.change || !r.at || r.sheet !== w.sheet.id) continue;
      const X = r.view ? w.xfs.get(r.view) : null;
      if (!X) continue;
      const [x, y] = X.P(r.at);
      const big = r.key === this.picked, R = (big ? 11 : 8) * k;
      const d = `M${f4(x)} ${f4(y - R)}L${f4(x + R * 0.95)} ${f4(y + R * 0.6)}L${f4(x - R * 0.95)} ${f4(y + R * 0.6)}Z`;
      s += `<path d="${d}" fill="none" stroke="${HALO}" stroke-opacity=".85" stroke-width="${f4((big ? 5 : 4) * k)}" stroke-linejoin="round"/>`
        + `<path d="${d}" fill="${BLUE}" fill-opacity=".18" stroke="${BLUE}" stroke-width="${f4((big ? 2.6 : 1.8) * k)}" stroke-linejoin="round"/>`;
    }
    return s;
  }
}
