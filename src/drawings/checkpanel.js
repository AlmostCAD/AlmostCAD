// DRAWING's Shop Drawing Check on the sheet (0.74.0, update C1): the shop drawing checked as the shop would - TAKEOFF's
// own checks and the sheet's (shopcheck.js) - listed in a panel over the sheet as TAKEOFF's CHECKS are (shop/panel.js).
// A row goes to its sheet and spot, picks what it is about (TAKEOFF's PROPERTIES opens on the sheet, a label is picked
// to drag) and offers its fix under the list; rings mark the problems on the sheet (overlay only, never printed). Show
// Disconnects marks every open end of the sheet's duct plans the same way, with the panel shut too.
//
//   new SheetCheck(ws): run() (gathers every sheet's duct plans, checks, shows), goTo(problem | null), next(dir), fix(p),
//   soon() (checked again after an edit, while the panel is open), markup() (the overlay's rings), openEnds(),
//   hide(), get shown
import { h, toast } from '../ui/dom.js';
import { shopPanel, section, hint, button, checkRows, runSection, fill } from '../shop/panel.js';
import { runChecks, kindsRun, tally, CHECK_WORDS } from '../takeoff/checks.js';
import { setEnd, setDevice, setBox, addAccessory } from '../takeoff/edit.js';
import { setFab } from '../takeoff/fab.js';
import { openPreferences } from '../ui/prefs.js';
import { COLORS } from '../view/viewport.js';
import { sheetChecks } from './shopcheck.js';
import { drawingNumbers } from './shoppieces.js';
import { constructionRows } from './shoptables.js';
import { gaugeSchedule, pressureOfPieces } from './gauges.js';
import { ftInches } from './draftinput.js';

const PPI = 96;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
// TAKEOFF's marks (takeoff/render.js setMarks): errors in the problem red, the rest in the check yellow
const RED = hex(COLORS.problem), YELLOW = hex(COLORS.check);
// a ring's halo (it reads on the plan's black lines) and the warning sign's mark
const HALO = '#ffffff', INK = '#000000';
// how much of the plan a row shows round its spot (real inches across)
const SPAN_IN = 18 * 12;
const FIX_ICON = { cap: 'duct-cap', damper: 'duct-damper', branchDamper: 'duct-damper', cfm: 'tk-vav', gauge: 'tk-check', labelsOn: 'dw-label-style', showLabel: 'dw-label-style', pickLabel: 'dw-label-style', standards: 'gear' };
const FIX_TIP = {
  cap: 'An end cap on the open end: the label writes HEAD after its number.',
  damper: 'A volume damper in the runout, as the notes or the spec call for.',
  branchDamper: 'A volume damper a foot into the branch from its take-off, as the spec calls for.',
  cfm: 'The box takes the air its schedule gives.',
  gauge: 'The piece is made in the gauge the shop\'s schedule wants for its pressure class.',
  labelsOn: 'The plan\'s duct labels on again: numbers, sizes, lengths and heights.',
  showLabel: 'The hidden number shown again.',
  pickLabel: 'The label picked: drag it clear.',
  standards: 'Preferences > Takeoff Standards: the gauge by duct width for each pressure class.',
};

/** The checks of TAKEOFF the shop runs (Preferences > Takeoff Standards, as TAKEOFF's takeoffKinds reads them). */
const kindsOf = (prefs) => { const on = prefs?.takeoff?.checks || {}; return new Set(Object.keys(CHECK_WORDS).filter((k) => on[k] !== false)); };

/** The drawing's construction table rows (DUCT CONSTRUCTION AND LEAKAGE CLASSES), the first on its sheets, or null. */
function constructionOf(dw) {
  for (const s of dw?.sheets || []) for (const t of s.tables || []) if (t.kind === 'construction' && Array.isArray(t.rows) && t.rows.length) return t.rows;
  return null;
}

export class SheetCheck {
  constructor(ws) {
    this.w = ws;
    this.app = ws.app;
    this.panel = null;
    this.problems = [];
    this.passed = [];
    this.picked = null;     // the row picked (its key)
    this.ran = false;
    this.busy = false;
    this.sig = '';
  }

  get shown() { return !!this.panel?.shown; }

  ensure() {
    if (!this.panel) {
      this.panel = shopPanel(this.app, { id: 'dw-check', title: 'SHOP DRAWING CHECK', key: 'dw-check', minW: 300, minH: 240, onClose: () => { this.picked = null; this.w.renderOverlay(); } });
    }
    return this.panel;
  }

  hide() { this.panel?.hide(); }

  /** What the check reads, written out: run again only when it changes (the takeoff, the plans, the gauge schedule). */
  signature() {
    const P = this.w.engine.planOfTakeoff();
    const dw = this.w.drawing;
    const plans = (dw?.sheets || []).map((s) => [s.id, s.views.filter((v) => v.type === 'plan'), (s.tables || []).filter((t) => t.kind === 'construction').map((t) => t.rows)]);
    return `${P?.sig || ''}|${JSON.stringify(plans)}|${JSON.stringify(this.app.prefs?.takeoff?.gauges || null)}|${JSON.stringify(this.app.prefs?.takeoff?.checks || null)}|${JSON.stringify(P?.job?.spec?.duct || null)}`;
  }

  /** Every duct plan of the drawing, as shopcheck.js reads them (their views worked out: labels, crops). */
  async gather() {
    const w = this.w, dw = w.drawing;
    const P = w.engine.planOfTakeoff();
    if (!dw || !P) return null;
    const shop = w.engine.shopOfTakeoff();
    const sheets = [];
    for (const sh of dw.sheets) {
      const views = [];
      for (const v of sh.views) {
        if (v.type !== 'plan') continue;
        const d = await w.engine.compute(dw, sh, v);
        if (!d?.plan || !Array.isArray(d.bbox)) continue;
        views.push({ id: v.id, box: d.bbox, labelsOn: v.labels !== false, labels: d.labels || [], crowded: d.crowded || 0, plabels: v.plabels || {} });
      }
      sheets.push({ id: sh.id, name: sh.title?.dwgNo || sh.name || '', views });
    }
    const kinds = kindsOf(this.app.prefs);
    const takeoff = runChecks(P.job, P.model, { standards: P.std, kinds });
    const rows = constructionOf(dw) || constructionRows(P.job);
    const out = sheetChecks({
      job: P.job, model: P.model, standards: P.std, pieces: shop.pieces, sheets, numbers: drawingNumbers(dw, shop.pieces),
      gauges: gaugeSchedule(this.app.prefs), pressureOf: pressureOfPieces(P.job, rows), takeoff, fmt: ftInches,
    });
    // (the passed rows of TAKEOFF's checks: only those Takeoff Standards runs)
    const on = new Set(kindsRun(P.job, kinds));
    const tkKinds = new Set(['connection', 'ceiling', 'clash', 'airflow', 'count']);
    out.passed = out.passed.filter((x) => !tkKinds.has(x.kind) || on.has(x.kind));
    out.names = new Map(sheets.map((s) => [s.id, s.name]));
    return out;
  }

  /** Check the drawing and show what was found (the panel opened). */
  async run({ show = true, quiet = false } = {}) {
    const p = this.ensure();
    if (show) p.show();
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      this.sig = this.signature();
      const out = await this.gather();
      this.ran = !!out;
      this.problems = out?.problems || [];
      this.passed = out?.passed || [];
      this.names = out?.names || new Map();
      if (this.picked && !this.problems.some((q) => q.key === this.picked)) this.picked = null;
      if (out && !quiet) {
        const t = tally(this.problems);
        const words = this.problems.length ? `${t.error} problem${t.error === 1 ? '' : 's'} · ${t.warn} to check${t.info ? ` · ${t.info} note${t.info === 1 ? '' : 's'}` : ''}` : 'The shop drawing checks out';
        toast(words, t.error + t.warn ? 'warn' : 'info', 2500);
      }
    } catch (e) {
      console.error(e);
      toast(`The check could not run: ${e?.message || e}`, 'error', 5000);
    } finally { this.busy = false; }
    this.render();
    this.w.renderOverlay();
    if (this.again) { this.again = false; this.soon(); }
  }

  /** After an edit, while the panel is open: checked again once the sheet has settled, when what it reads changed. */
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
    const P = w.engine.planOfTakeoff();
    if (!this.ran) {
      fill(p.body,
        hint(P ? 'Check the shop drawing: open ends, numbers, sizes and heights, labels, dampers, joints, gauges, the ceiling and the boxes\' air.' : 'The check reads the design\'s takeoff: open it in TAKEOFF first.'),
        runSection(h('div', { class: 'btn-row' },
          button('Check Now', 'tk-check', () => this.run(), !P || this.busy, 'Check every sheet of the shop drawing', { primary: true }))));
      return;
    }
    const t = tally(this.problems);
    const many = (w.drawing?.sheets || []).length > 1;
    const rows = [
      ...this.problems.map((q) => ({ key: q.key, sev: q.sev, text: many && q.sheet && this.names.get(q.sheet) ? `${q.text} · ${this.names.get(q.sheet)}` : q.text })),
      ...this.passed.map((x) => ({ key: `ok:${x.kind}`, sev: 'ok', text: x.text })),
    ];
    const list = rows.length ? checkRows(rows, { onPick: (c) => this.goTo(c ? this.problems.find((q) => q.key === c.key) : null), selected: this.picked }).el : hint('Nothing to check: the drawing has no duct plan.');
    const pp = this.problems.find((q) => q.key === this.picked);
    const why = pp ? hint(pp.sub || pp.text) : null;
    const fx = pp?.fix && pp.fix.do !== 'pick' ? h('div', { class: 'btn-row' }, button(pp.fix.label, FIX_ICON[pp.fix.do] || 'tk-check', () => this.fix(pp), this.busy, FIX_TIP[pp.fix.do] || '')) : null;
    const counts = h('div', { class: 'tk-counts' },
      h('span', null, this.problems.length ? `${t.error} problem${t.error === 1 ? '' : 's'} · ${t.warn} to check${t.info ? ` · ${t.info} note${t.info === 1 ? '' : 's'}` : ''}` : 'The shop drawing checks out'));
    const sec = section('CHECKS', list, why, fx);
    sec.classList.add('tk-list');
    fill(p.body, counts, sec,
      runSection(h('div', { class: 'btn-row' },
        button('Check Again', 'tk-check', () => this.run(), this.busy, 'Check every sheet of the shop drawing again', { primary: true }),
        button('Next Problem', 'tk-next', () => this.next(1), !this.problems.some((q) => q.sev !== 'info'), 'The next problem: its sheet and spot, and what it is about picked'))));
    sec.querySelector('.sp-check.sel')?.scrollIntoView({ block: 'nearest' });
  }

  /** A row: to its sheet, its spot in the middle, what it is about picked (null lets go). */
  async goTo(q) {
    const w = this.w;
    if (!q) { this.picked = null; this.render(); w.renderOverlay(); return; }
    this.picked = q.key;
    this.render();
    const i = (w.drawing?.sheets || []).findIndex((s) => s.id === q.sheet);
    if (i >= 0 && i !== w.sheetIdx) await w.setSheet(i, { fit: false });
    const X = q.view ? w.xfs.get(q.view) : null;
    if (X && q.at) {
      const c = X.P(q.at);
      w.zoomToPaper(c, Math.max(1.5, SPAN_IN * (X.s || 1 / 48)));
    }
    // what it is about: a label picked (to drag), else its duct or device (TAKEOFF's PROPERTIES on the sheet)
    const mod = w.ductMod();
    const label = q.fix?.do === 'pickLabel' ? `pl~${q.fix.view}~${q.fix.id}` : null;
    if (label && w.item(label)) {
      mod?.setPicks([]);
      w.sel.clear();
      w.sel.add(label);
      w.render();
    } else if (mod && q.items?.length && q.sheet) {
      if (w.sel.size) { w.sel.clear(); w.render(); }
      mod.setPicks(mod.levelPicks({ key: q.items[0], ref: null }, 1));
    }
    w.renderOverlay();
  }

  /** The next problem after the one picked (errors and warnings; notes when there is nothing else). */
  async next(dir = 1) {
    if (!this.ran) await this.run({ quiet: true });
    else this.ensure().show();
    const list = this.problems.filter((q) => q.sev !== 'info');
    const pool = list.length ? list : this.problems;
    if (!pool.length) { toast('The shop drawing checks out', 'info', 1800); return null; }
    const i = pool.findIndex((q) => q.key === this.picked);
    const q = i < 0 ? pool[dir > 0 ? 0 : pool.length - 1] : pool[(i + dir + pool.length) % pool.length];
    await this.goTo(q);
    return q;
  }

  /** A row's fix (one undo step), then the check again. */
  async fix(q) {
    const w = this.w, f = q?.fix;
    if (!f) return;
    const mod = w.ductMod();
    let ok = false;
    const viewOf = (id) => { for (const s of w.drawing?.sheets || []) { const v = s.views.find((x) => x.id === id); if (v) return v; } return null; };
    switch (f.do) {
      case 'cap': ok = !!mod?.apply(`Cap on ${f.run}'s ${f.which}`, (j) => setEnd(j, { run: f.run, which: f.which }, 'cap'), { picks: () => mod.picks }); break;
      case 'damper': ok = !!mod?.apply(`Volume damper at ${f.tag}`, (j) => setDevice(j, f.tag, { vd: true }), { picks: () => mod.picks }); break;
      case 'branchDamper': ok = !!mod?.apply(`Volume damper on ${f.run}`, (j) => addAccessory(j, { run: f.run, kind: 'straight' }, f.at, f.type), { picks: () => mod.picks }); break;
      case 'cfm': ok = !!mod?.apply(`${f.tag} at ${f.cfm} cfm`, (j) => setBox(j, f.tag, { cfm: f.cfm }), { picks: () => mod.picks }); break;
      case 'gauge': ok = !!mod?.apply(`${f.gauge} ga on ${f.run}`, (j) => setFab(j, [f.ref || { run: f.run, kind: 'line' }], 'gauge', f.gauge), { picks: () => mod.picks }); break;
      case 'labelsOn': {
        if (!viewOf(f.view)) return;
        await w.edit('Labels On', () => { const v = viewOf(f.view); if (v) delete v.labels; });
        ok = true;
        break;
      }
      case 'showLabel': {
        if (!viewOf(f.view)) return;
        await w.edit('Show Label', () => {
          const v = viewOf(f.view), o = v?.plabels?.[f.id];
          if (!o) return;
          delete o.hide;
          if (!Object.keys(o).length) delete v.plabels[f.id];
        });
        ok = true;
        break;
      }
      case 'pickLabel': await this.goTo(q); return;
      case 'standards': openPreferences(this.app, 'Takeoff Standards'); return;
      default: await this.goTo(q); return;
    }
    if (!ok) return;
    await (w._refreshing || null);
    await this.run({ show: false, quiet: true });
  }

  /** The sheet's open ends (Show Disconnects): [{ at (paper), view }] on the sheet shown. */
  openEnds() {
    const w = this.w;
    const P = w.engine.planOfTakeoff();
    if (!P || !w.sheet) return [];
    const out = [];
    for (const v of w.sheet.views) {
      if (v.type !== 'plan') continue;
      const d = w.viewData?.get(v.id), X = w.xfs.get(v.id);
      if (!d?.plan || !Array.isArray(d.bbox) || !X) continue;
      const b = d.bbox;
      const out$ = new Set((P.job.runs || []).filter((r) => r.leftOut).map((r) => r.id));
      // (0.75.0) a line Temporary Hide/Isolate leaves out of the sheet shows no sign either
      const shown = w.tempOf?.() ? new Set((w.ductTargets() || []).map((t) => t.key)) : null;
      for (const e of P.model.ends || []) {
        if (e.kind !== 'open' || /^open ended/i.test(e.note || '') || !e.at || out$.has(e.run) || (shown && !shown.has(`run:${e.run}`))) continue;
        if (e.at[0] < b[0] || e.at[0] > b[2] || e.at[1] < b[1] || e.at[1] > b[3]) continue;
        out.push({ at: X.P(e.at), run: e.run, which: e.which, view: v.id });
      }
    }
    return out;
  }

  /** The overlay: a ring on each problem of the sheet shown (the picked one heavier), and the open ends when shown. */
  markup() {
    const w = this.w;
    const k = 1 / (PPI * w.zoom);
    let s = '';
    if (w.showOpen) {
      for (const e of this.openEnds()) {
        const [x, y] = e.at, r = 7 * k;
        s += `<path d="M${f4(x)} ${f4(y - r * 1.25)}L${f4(x + r * 1.1)} ${f4(y + r * 0.7)}L${f4(x - r * 1.1)} ${f4(y + r * 0.7)}Z" fill="${YELLOW}" fill-opacity=".9" stroke="${INK}" stroke-width="${f4(0.8 * k)}"/>`
          + `<line x1="${f4(x)}" y1="${f4(y - r * 0.55)}" x2="${f4(x)}" y2="${f4(y + r * 0.1)}" stroke="${INK}" stroke-width="${f4(1.4 * k)}"/>`
          + `<circle cx="${f4(x)}" cy="${f4(y + r * 0.38)}" r="${f4(0.75 * k)}" fill="${INK}"/>`;
      }
    }
    if (!this.shown || !this.ran || !w.sheet) return s;
    for (const q of this.problems) {
      if (q.sev === 'info' || !q.at || q.sheet !== w.sheet.id) continue;
      const X = q.view ? w.xfs.get(q.view) : null;
      if (!X) continue;
      const [x, y] = X.P(q.at);
      const picked = q.key === this.picked;
      const col = q.sev === 'error' ? RED : YELLOW;
      s += `<circle cx="${f4(x)}" cy="${f4(y)}" r="${f4((picked ? 13 : 9) * k)}" fill="none" stroke="${HALO}" stroke-opacity=".8" stroke-width="${f4((picked ? 5 : 4) * k)}"/>`
        + `<circle cx="${f4(x)}" cy="${f4(y)}" r="${f4((picked ? 13 : 9) * k)}" fill="none" stroke="${col}" stroke-width="${f4((picked ? 3 : 2) * k)}"/>`;
    }
    return s;
  }
}
