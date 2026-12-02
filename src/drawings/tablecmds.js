// A shop drawing's tables' commands (0.66.0, the third update of the shop drawing round): Construction Table (the duct
// construction and leakage classes, a row a duct system, edited in a dialog), Label Legend and Piece List (both drawn
// from the drawing: the label words Label Style shows, this sheet's numbered pieces), each placed by a click like the
// parts list; double-clicking one edits it. The tables themselves are shoptables.js; render.js draws them.
import { h, iconEl, modal, toast } from '../ui/dom.js';
import { shopTableSize, tableRecord, addTable } from './sheetops.js';
import { piecesPerColumn, sealClassFor, pressureValue, pressureWords, PRESSURE_CLASSES } from './shoptables.js';
import { changesOf } from './changespanel.js';
import { changesTable, CHANGES_TITLE } from './contractchanges.js';
import { drawingNumbers } from './shoppieces.js';
import { getHangerTables, hangerTablesWhy } from '../takeoff/hangertables.js';

const ws = (app) => app.drawingWs;
const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
const hint = (t) => h('div', { class: 'sl-hint' }, t);
const stop = (e) => { if (e.key !== 'Escape') e.stopPropagation(); };

/** The paper size of a sheet table of a shop drawing as it will be drawn. */
function sizeOfTable(app, t) {
  const w = ws(app);
  const shop = w.engine.shopOfTakeoff();
  const nos = shop ? drawingNumbers(w.drawing, shop.pieces)[w.sheet.id] || {} : {};
  const c = t.kind === 'changes' ? changesOf(w) : null;
  const hangers = t.kind === 'hangers' ? w.engine.hangersOfTakeoff() : null;
  return shopTableSize(t, { style: w.drawing.style, shop, nos, changes: c ? { read: c.read, rows: changesTable(c.out.rows) } : null, hangers });
}

/** Click to put a table on the sheet (its top-left corner); Escape leaves it off. */
function placeTable(app, t, what) {
  const w = ws(app);
  let cur = null;
  w.startTool({
    id: `dw.place.${t.kind}`, hint: `Click to place the ${what} (its top-left corner)`,
    move: (q) => { cur = q; w.renderOverlay(); },
    down: async (q) => {
      w.endTool();
      await w.edit(what.replace(/^./, (c) => c.toUpperCase()), (d, s) => { addTable(s, t, q); }, { recompute: false });
      w.selectIds?.([t.id]);
    },
    overlay: () => {
      if (!cur) return '';
      const sz = sizeOfTable(app, t);
      return `<rect x="${cur[0]}" y="${cur[1]}" width="${sz.w}" height="${sz.h}" fill="rgba(47,143,216,.08)" stroke="#2f8fd8" stroke-width="0.012"/>`;
    },
  });
}

/**
 * The construction table's dialog: a row a duct system (its pressure class, seal class, leakage classes and test
 * pressure), the title and the note under it. Resolves the new { title, rows, note }, or null on Cancel.
 */
function constructionDialog(t, { placing = false } = {}) {
  return new Promise((resolve) => {
    const rows = [];
    const table = h('table', { class: 'ptable' });
    const wrap = h('div', { class: 'ptable-wrap ct-wrap' }, table);
    const head = h('tr', null, ...['Duct system', 'Pressure class', 'Seal class', 'Leakage: rect.', 'Round', 'Flat oval', 'Test pressure', ''].map((x) => h('th', null, x)));
    const list = h('datalist', { id: 'ct-pressures' }, ...PRESSURE_CLASSES.flatMap((v) => [h('option', { value: pressureWords(v) }), h('option', { value: pressureWords(-v) })]));
    const inp = (v, label, wide = false) => {
      const el = h('input', { class: wide ? 'inp' : 'inp ct-class', value: v ?? '', spellcheck: 'false', 'aria-label': label });
      el.addEventListener('keydown', stop);
      return el;
    };
    const sealSel = (v) => {
      const s = h('select', { class: 'inp ct-class', 'aria-label': 'Seal class' }, ...['', 'A', 'B', 'C'].map((x) => h('option', { value: x }, x || '-')));
      s.value = ['A', 'B', 'C'].includes(v) ? v : '';
      return s;
    };
    const rowOf = (r = {}) => {
      const o = {
        system: inp(r.system, 'Duct system', true), pressure: inp(r.pressure, 'Pressure class'), seal: sealSel(r.seal),
        rect: inp(r.rect, 'Leakage class, rectangular'), round: inp(r.round, 'Leakage class, round'), oval: inp(r.oval, 'Leakage class, flat oval'), test: inp(r.test, 'Test pressure'),
      };
      o.pressure.setAttribute('list', 'ct-pressures');
      const del = h('button', { class: 'btn small', title: 'Delete this row' }, iconEl('trash'));
      o.tr = h('tr', null, ...['system', 'pressure', 'seal', 'rect', 'round', 'oval', 'test'].map((k) => h('td', null, o[k])), h('td', null, del));
      del.addEventListener('click', () => { rows.splice(rows.indexOf(o), 1); render(); });
      return o;
    };
    const render = () => { table.replaceChildren(head, ...rows.map((o) => o.tr)); };
    for (const r of t.rows || []) rows.push(rowOf(r));
    render();
    const add = h('button', { class: 'btn' }, 'Add a System');
    add.addEventListener('click', () => { rows.push(rowOf({})); render(); rows[rows.length - 1].system.focus(); });
    const seal = h('button', { class: 'btn', title: 'Each row\'s seal class from its pressure class (SMACNA Table 1-1)' }, 'Seal Classes from SMACNA');
    seal.addEventListener('click', () => {
      for (const o of rows) {
        const p = pressureValue(o.pressure.value);
        if (Number.isFinite(p)) o.seal.value = sealClassFor(p, { upstreamOfBoxes: /UPSTREAM/i.test(o.system.value) });
      }
    });
    const title = inp(t.title ?? 'DUCT CONSTRUCTION AND LEAKAGE CLASSES', 'Title', true);
    const note = h('textarea', { class: 'inp', rows: 2, spellcheck: 'false', 'aria-label': 'Note under the table' });
    note.value = t.note || '';
    note.addEventListener('keydown', stop);
    let out = null;
    modal({
      title: 'CONSTRUCTION TABLE', width: 900,
      body: h('div', { class: 'ct-dlg' },
        row('Title', title),
        wrap, list,
        h('div', { class: 'dw-inline' }, add, seal),
        row('Note', note),
        hint('Fill it in from the job\'s specification. The pressure classes start as SMACNA\'s when a design names none: 2" W.C. between the supply fan and the VAV boxes, 1" W.C. for all other duct. Leakage classes and test pressures come only from the specification.')),
      buttons: [
        { label: placing ? 'Place' : 'OK', primary: true, action: () => {
          out = {
            title: title.value.trim(),
            rows: rows.map((o) => ({ system: o.system.value.trim(), pressure: o.pressure.value.trim(), seal: o.seal.value, rect: o.rect.value.trim(), round: o.round.value.trim(), oval: o.oval.value.trim(), test: o.test.value.trim() })).filter((r) => Object.values(r).some(Boolean)),
            note: note.value.trim(),
          };
        } },
        { label: 'Cancel' },
      ],
      onClose: () => resolve(out),
    });
  });
}

/** Construction Table: the duct systems' construction and leakage classes (this sheet's table, else a new one). */
export async function constructionCmd(app) {
  const w = ws(app);
  if (!w?.drawing) return;
  const have = w.sheet.tables.find((t) => t.kind === 'construction');
  if (have) return editShopTable(app, { kind: 'table', obj: have });
  const job = w.engine.planOfTakeoff()?.job || null;
  const t = tableRecord('construction', { job }).table;
  const r = await constructionDialog(t, { placing: true });
  if (!r) return;
  Object.assign(t, r);
  placeTable(app, t, 'construction table');
}

/** Label Legend: what the duct labels' words mean (the ones Label Style shows). */
export async function legendCmd(app) {
  const w = ws(app);
  if (!w?.drawing) return;
  placeTable(app, tableRecord('legend').table, 'label legend');
}

/** Piece List: this sheet's numbered pieces, number by number (number, item, size, length). */
export async function pieceListCmd(app) {
  const w = ws(app);
  if (!w?.drawing) return;
  const shop = w.engine.shopOfTakeoff();
  const nos = shop ? drawingNumbers(w.drawing, shop.pieces)[w.sheet.id] || {} : {};
  if (!Object.keys(nos).length) { toast('This sheet has no numbered pieces: it needs a duct plan of the takeoff with its labels on', 'info', 4000); return; }
  placeTable(app, tableRecord('pieces').table, 'piece list');
}

/**
 * (0.91.0) Hanger Schedule: a row for each kind of hanger the takeoff's hangers are (takeoff/hangers.js), with SMACNA's
 * rules and tables as the note under it - drawn from the hangers as they are.
 */
export async function hangerScheduleCmd(app) {
  const w = ws(app);
  if (!w?.drawing) return;
  if (!getHangerTables()) { toast(hangerTablesWhy(), 'error', 7000); return; }
  const hg = w.engine.hangersOfTakeoff();
  if (!hg) { toast('Lay out the hangers first: TAKEOFF > MODIFY > Lay Out Hangers (or DUCT > HANGERS here)', 'info', 4500); return; }
  const have = w.sheet.tables.find((t) => t.kind === 'hangers');
  if (have) { w.selectIds?.([have.id]); toast('This sheet has the hanger schedule already: it follows the hangers', 'info', 3500); return; }
  placeTable(app, tableRecord('hangers').table, 'hanger schedule');
}

/**
 * (0.76.0) Changes Table: the changes from the contract drawings (DUCT > CHECK > Changes from Contract's list, numbered
 * as it numbers them, with the reasons typed there).
 */
export async function changesTableCmd(app) {
  const w = ws(app);
  if (!w?.drawing) return;
  if (!w.engine.planOfTakeoff()) { toast('The table reads the design\'s takeoff: open it in TAKEOFF first', 'info', 3500); return; }
  const have = w.sheet.tables.find((t) => t.kind === 'changes');
  if (have) { w.selectIds?.([have.id]); toast('This sheet has the table already: it follows the list (DUCT > CHECK > Changes from Contract)', 'info', 3500); return; }
  placeTable(app, tableRecord('changes').table, 'changes table');
}

/** A shop drawing table's Edit: the construction table's rows, else a legend's, piece list's or changes table's title. */
export async function editShopTable(app, it) {
  const w = ws(app), t = it.obj;
  if (t.kind === 'construction') {
    const r = await constructionDialog(t);
    if (r) await w.edit('Edit construction table', () => { Object.assign(t, r); }, { recompute: false });
    return;
  }
  const title = h('input', { class: 'inp', value: t.title ?? (t.kind === 'legend' ? 'DUCT LABEL LEGEND' : t.kind === 'changes' ? CHANGES_TITLE : t.kind === 'hangers' ? 'HANGER SCHEDULE' : 'PIECE LIST') });
  title.addEventListener('keydown', stop);
  // a piece list's column holds this many pieces, then goes on in another beside it
  const per = t.kind === 'pieces' ? h('input', { class: 'inp', type: 'number', min: 5, max: 200, step: 1, value: String(piecesPerColumn(t)) }) : null;
  per?.addEventListener('keydown', stop);
  const what = t.kind === 'legend' ? 'Its rows are the words the duct labels show (Label Style).' : t.kind === 'hangers' ? 'Its rows are the kinds of hanger the takeoff\'s hangers are, sized by SMACNA\'s tables: TAKEOFF > MODIFY > Lay Out Hangers lays them out, and Takeoff Standards > Hangers says how.' : t.kind === 'changes' ? 'Its rows are the changes the Changes from Contract list holds, numbered as it numbers them, with the reasons typed there. Open the list to give a change its reason or leave one out.' : 'Its rows are this sheet\'s numbered pieces, as the duct plans number them. A long list goes on in columns side by side.';
  modal({
    title: t.kind === 'legend' ? 'LABEL LEGEND' : t.kind === 'changes' ? 'CHANGES TABLE' : t.kind === 'hangers' ? 'HANGER SCHEDULE' : 'PIECE LIST', width: 440,
    body: h('div', null, row('Title', title), per ? row('Rows in a column', per) : null, hint(what)),
    buttons: [{ label: 'OK', primary: true, action: () => w.edit('Edit table', () => {
      t.title = title.value.trim();
      if (per) { const n = Math.round(Number(per.value)); if (Number.isFinite(n) && n >= 5 && n <= 200) t.perColumn = n; }
    }, { recompute: false }) }, ...(t.kind === 'changes' ? [{ label: 'Open the List', action: () => { w.changes?.run(); } }] : []), { label: 'Cancel' }],
  });
}

export const SHOP_TABLE_KINDS = new Set(['construction', 'legend', 'pieces', 'changes', 'hangers']);
