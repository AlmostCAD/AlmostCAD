// The side panels of the JD Takeoff page, built with JD PDF's kit and classes. Left: the drawing set (each sheet with
// a dot - read, to check, skipped) and what was found on it (each list with its count and how many need a look).
// Right: the list picked on the left as a sortable table with a status mark per row, and the picked row's card
// (everything read for it, why it needs a look, Edit… and Ask AI…).
import { h, ico, popupMenu } from '@jdpdf/ui/dom.js';
import { effective, countOf, countWords, sortValue, ocrWords, turnedWords, aiCount } from './model.js';
import { layerTree, layerShown } from '../engine/layers.js';

const fmt = (n) => Number(n || 0).toLocaleString('en-US');
// a count and its word: 1 row, 2 rows (the lists' units)
const ONE = { types: 'type', rows: 'row', characters: 'character', devices: 'device', runs: 'run', boxes: 'box', rooms: 'room', marks: 'mark', symbols: 'symbol' };
const units = (n, unit) => countWords(n, ONE[unit] || unit, unit);
const STATUS_WORD = { read: 'Read', check: 'To check', accepted: 'Accepted', edited: 'Edited', omitted: 'Left out' };
/** The mark of a status in the list (JD PDF's sheet-number marks: ✓ green, ! yellow). */
const MARK = { read: ['ok', '✓'], accepted: ['ok', '✓'], edited: ['ok', '✓'], check: ['warn', '!'], omitted: ['', '–'] };
const MARK_TIP = { read: 'Read', accepted: 'Accepted by you', edited: 'Edited by you', check: 'To check', omitted: 'Left out of the takeoff' };
// (0.87.0) a row AI control checked, left out or changed: an AI tag beside its mark, until you accept or edit it yourself
const AI_TIP = { accepted: 'Accepted by AI control: it counts as checked', edited: 'Changed by AI control: check it, then Accept', check: 'Changed by AI control: check it, then Accept', omitted: 'Left out by AI control' };

/** A sheet's dot: on = read, warn = to check, '' (grey) = not read for the takeoff. */
export function sheetState(sheet, checks) {
  if (!sheet.read) return '';
  if (checks > 0 || sheet.linework || sheet.chars.read < sheet.chars.total) return 'warn';
  return 'on';
}

export class SetPanel {
  /** app: the page (its model, review, picks). */
  constructor(app) {
    this.app = app;
    // the sheets scroll in their own part, so what was found stays in sight under them on a big set
    this.list = h('div.jp-mlist.tk-sheets');
    this.found = h('div.jp-mlist.tk-found');
    this.el = h('div.jp-left', h('div.jp-lbody', h('div.jp-pane', this.list, this.found)));
    this.refresh();
  }

  refresh() {
    const { model, review, set } = this.app;
    const L = this.list;
    const F = this.found;
    const top = L.scrollTop;
    const ftop = F.scrollTop;
    L.replaceChildren();
    F.replaceChildren();
    F.style.display = model ? '' : 'none';
    if (!model) {
      L.append(h('div.jp-empty-list', 'Open a drawing set: its sheets and what was read on them show here.'));
      return;
    }
    // checks by page (rows to check on each sheet)
    const checksOn = new Map();
    for (const l of model.lists) for (const r of l.rows) if (effective(r, review).status === 'check') checksOn.set(r.page, (checksOn.get(r.page) || 0) + 1);
    const sec = (title, note) => h('div.jp-props-sec.jp-chest-sec', h('span', title), note ? h('small', note) : null);
    L.append(sec('Drawing set', `${set.name.replace(/\.(pdf|dxf|dwg)$/i, '')}${/\.dxf$/i.test(set.name) ? ' (DXF)' : /\.dwg$/i.test(set.name) ? (set.converted?.by === 'builtin' ? ` (DWG${set.converted.version ? `, ${set.converted.version} format` : ''}, read by AlmostTakeoff)` : ` (DWG, converted by ${set.converted?.by === 'oda' ? 'the ODA File Converter' : 'LibreDWG'})`) : ''} · ${model.sheets.length} sheet${model.sheets.length === 1 ? '' : 's'}`));
    for (const s of model.sheets) {
      const k = checksOn.get(s.n) || 0;
      const st = sheetState(s, k);
      // (a sheet read by OCR alone has no characters a font names: its line is what OCR read)
      const tip = [`${s.number}${s.title ? ` · ${s.title}` : ''}`];
      if (!s.read) tip.push(`${s.kindWord}: not read for the takeoff`);
      else if (s.chars.total || !s.ocr) tip.push(`${fmt(s.chars.read)} of ${countWords(s.chars.total, 'character')} read`);
      const ow = ocrWords(s);
      if (ow) tip.push(ow);
      // (engine 1.20) a sheet drawn turned on its page, read upright (said only of a sheet read, as the status bar does)
      const tw = s.read ? turnedWords(s) : '';
      if (tw) tip.push(tw);
      // (0.68.0) why no plan of it was read, and the plans marked on it
      if (s.planWhy) tip.push(`No plan view read: ${s.planWhy}. Right-click: Read a Duct Plan…`);
      if (s.marked) tip.push(`${countWords(s.marked, 'plan')} marked by you (Read a Duct Plan)`);
      if (k) tip.push(`${k} to check`);
      const row = h('div.jp-mrow.tk-sheet', { dataset: { n: String(s.n) }, title: tip.join('\n') },
        h('span', h('i.jd-dot', { class: `jd-dot${st ? ` ${st}` : ''}` })),
        h('span.tk-sno', s.number),
        h('span.tk-stitle', s.read ? (s.title || s.kindWord) : `${s.kindWord} (skipped)`),
        h('small.tk-warn', k ? String(k) : ''));
      row.classList.toggle('selected', this.app.sheetN === s.n);
      row.addEventListener('click', () => this.app.pickSheet(s.n));
      // (0.68.0) a right click: a plan on it marked by hand, or one marked before taken away
      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        const marked = this.app.sheetPlansOf(s.n);
        popupMenu([
          { header: `${s.number}${s.title ? ` · ${s.title}` : ''}` },
          { label: 'Read a Duct Plan…', icon: 'tk-plan', run: () => this.app.readPlanStart(s.n) },
          ...marked.map((m, i) => ({ label: `Stop Reading "${m.title}"`, run: () => this.app.unmarkPlan(s.n, i) })),
        ], ev.clientX, ev.clientY, { minWidth: 220 });
      });
      L.append(row);
    }
    const item = (l, label, emptyWord = '—') => {
      if (!l) return h('div.jp-titem.tk-count.none', h('span', label), h('span', h('small', emptyWord)));
      const c = countOf(l.rows, review);
      const val = l.unit === 'types' ? units(c.total, 'types') : fmt(c.total);
      const el = h('div.jp-titem.tk-count', { dataset: { list: l.id }, title: `${l.title} - ${l.sheets.join(', ')}` },
        h('span', label), h('span', val, c.check ? h('small.tk-warn', ` · ${fmt(c.check)} to check`) : null));
      el.classList.toggle('selected', this.app.listId === l.id);
      el.addEventListener('click', () => this.app.showList(l.id));
      return el;
    };
    const scheds = model.lists.filter((l) => l.group === 'schedules');
    F.append(sec('Found on the schedules', scheds.length ? '' : 'none read'));
    for (const l of scheds) F.append(item(l, l.label));
    const of = (id) => model.listOf.get(id) || null;
    // (0.68.0) nothing on the plans: whether no plan view was read, or the ones read held nothing - and the way to mark one
    const planRows = model.lists.some((l) => l.group === 'plans');
    F.append(sec('Found on the plans', planRows ? '' : this.app.result?.plans?.length ? 'nothing found on the plan views read' : 'no plan view read'));
    if (!planRows) {
      const b = h('button.jp-btn.small.tk-markplan', { type: 'button', title: 'Drag a box around a duct plan on the sheet and give its scale: it is read as a duct plan' }, ico('tk-plan'), 'Read a Duct Plan…');
      b.addEventListener('click', () => this.app.readPlanStart(this.app.planSheet()));
      F.append(h('div.tk-markrow', b));
    }
    F.append(item(of('devices'), 'Air devices'), item(of('runs'), 'Duct runs'), item(of('marks'), 'Dampers & access'), item(of('vavs'), 'VAV boxes'), item(of('rooms'), 'Rooms'));
    if (of('symbols')) F.append(item(of('symbols'), 'Legend symbols'));
    // (round 9, #83) what changed since an earlier set of the job (Compare)
    if (of('changes')) {
      F.append(sec('Changes', this.app.changes?.file ? `since ${this.app.changes.file}` : ''));
      F.append(item(of('changes'), of('changes').rows.length ? 'Changes' : 'Nothing changed'));
    }
    // (0.87.0) what an AI app did through AI control, list by list (a click shows that list with only those rows)
    const byAi = model.lists.map((l) => ({ l, n: aiCount(l.rows, review) })).filter((x) => x.n);
    if (byAi.length) {
      F.append(sec('Done by AI', 'AI control'));
      for (const { l, n } of byAi) {
        const el = h('div.jp-titem.tk-count.tk-ai-item', { dataset: { aiList: l.id }, title: `${l.title}: ${n} done by AI control. Accept or edit a row yourself and its AI tag goes.` }, h('span', l.label), h('span', fmt(n), h('small.tk-ai', ' AI')));
        el.classList.toggle('selected', this.app.listId === l.id && this.app.aiOnly);
        el.addEventListener('click', () => this.app.showList(l.id, { aiOnly: true }));
        F.append(el);
      }
    }
    // characters no font names (to check), and the ones the glyph library read in this set (to see, and to correct)
    if (of('glyphs') || of('library')) {
      F.append(sec('Characters', 'the glyph library learns them'));
      if (of('glyphs')) F.append(item(of('glyphs'), 'Not read'));
      if (of('library')) F.append(item(of('library'), 'From the library'));
    }
    this.#layers(F, sec);
    L.scrollTop = top;
    F.scrollTop = ftop;
  }

  /**
   * The layers of the sheet on show: every line and word of a plan sheet sorted into classes (engine/layers.js), each
   * with a box to show or hide it and its count; "Show as layers" draws the sheet from its own lines so a hidden
   * class goes; "Color by layer" colors them by class. The one identified by a click is marked.
   */
  #layers(F, sec) {
    const app = this.app;
    const st = app.layersState();
    const n = app.sheetN;
    const onPlan = !!n && app.result?.plans.some((p) => p.page === n);
    if (!onPlan && !st.on) return;
    const sheet = app.model.sheets.find((s) => s.n === n);
    F.append(sec('Layers', onPlan ? sheet?.number || '' : 'plan sheets only'));
    const onBox = h('input', { type: 'checkbox', checked: st.on, onchange: () => app.setLayersOn(onBox.checked) });
    const colBox = h('input', { type: 'checkbox', checked: st.colour, disabled: !st.on, onchange: () => app.setLayersColour(colBox.checked) });
    F.append(h('div.jp-pane-tools.tk-layer-tools',
      h('label.jp-chk', { title: 'Draw the sheet from its own lines, a layer at a time: a hidden layer goes from the sheet' }, onBox, 'Show as layers'),
      h('label.jp-chk', { title: 'Color every line and word by its layer' }, colBox, 'Color by layer')));
    if (!onPlan) return;
    const ld = app.layeredOf(n);
    if (!ld) {
      F.append(h('div.jp-empty-list', st.on ? 'Sorting the sheet into layers…' : 'Turn on Show as layers to sort this sheet into its layers.'));
      return;
    }
    const hidden = ld.hidden;
    const ident = app.layers.ident?.page === n ? app.layers.ident.hit?.cls : null;
    const folded = app.layers.folded; // the parents folded shut (this session)
    const row = (c, depth, kids) => {
      const box = h('input', { type: 'checkbox', checked: layerShown(c.id, hidden), disabled: !st.on, onchange: () => app.setLayerHidden(c.id, !box.checked) });
      // (a child of a hidden parent shows as off and greyed: the parent's box brings it back)
      if (!hidden.has(c.id) && !layerShown(c.id, hidden)) box.disabled = true;
      // a parent folds and unfolds on its caret
      const caret = kids ? h('button.tk-fold', { title: folded.has(c.id) ? 'Show its layers' : 'Fold its layers', onclick: () => { if (folded.has(c.id)) folded.delete(c.id); else folded.add(c.id); this.refresh(); } }, folded.has(c.id) ? '▸' : '▾') : h('span.tk-fold');
      const el = h('div.jp-titem.tk-count.tk-layer', { dataset: { layer: c.id, depth: String(depth) }, title: `${c.label}: ${fmt(c.n)} on this sheet` },
        h('span.tk-layer-name', caret, h('label.jp-chk', box, h('span', c.label))), h('span', fmt(c.n)));
      el.style.paddingLeft = `${8 + depth * 14}px`;
      el.classList.toggle('selected', ident === c.id || (!!ident && kids && folded.has(c.id) && ident.startsWith(`${c.id}.`)));
      el.classList.toggle('off', !layerShown(c.id, hidden));
      return el;
    };
    const walk = (nodes, depth) => {
      for (const c of nodes) {
        if (!c.n) continue;
        const kids = c.children.some((k) => k.n);
        F.append(row(c, depth, kids));
        if (kids && !folded.has(c.id)) walk(c.children, depth + 1);
      }
    };
    walk(layerTree(ld.classes), 0);
    const pal = h('div.jp-pane-foot.tk-layer-foot',
      h('button.jp-btn.small', { title: 'Show every layer again', onclick: () => app.setLayerHidden(null, false) }, 'Show All'),
      h('small', `${fmt(ld.tier.engine)} by what was read · ${fmt(ld.tier.style)} by pen and shape${ld.tier.ocg ? ` · ${fmt(ld.tier.ocg)} by the PDF's layers` : ''}`));
    F.append(pal);
  }

  /** The layer identified by a click marked (without drawing the panel again; a folded parent stands for its child). */
  markLayer(id) {
    const shown = id && !this.found.querySelector(`.tk-layer[data-layer="${id}"]`) && id.includes('.') ? id.split('.')[0] : id;
    for (const el of this.found.querySelectorAll('.tk-layer')) el.classList.toggle('selected', !!shown && el.dataset.layer === shown);
    const sel = shown ? this.found.querySelector(`.tk-layer[data-layer="${shown}"]`) : null;
    if (sel && this.el.offsetParent) {
      const r = sel.getBoundingClientRect(), lr = this.found.getBoundingClientRect();
      if (r.top < lr.top || r.bottom > lr.bottom) sel.scrollIntoView({ block: 'nearest' });
    }
  }

  /** The sheet on show marked (without drawing the panel again). */
  markSheet() {
    let sel = null;
    for (const el of this.list.querySelectorAll('.tk-sheet')) {
      const on = Number(el.dataset.n) === this.app.sheetN;
      el.classList.toggle('selected', on);
      if (on) sel = el;
    }
    // the sheet on show stays in sight in its list
    if (sel && this.el.offsetParent) {
      const r = sel.getBoundingClientRect(), lr = this.list.getBoundingClientRect();
      if (r.top < lr.top || r.bottom > lr.bottom) sel.scrollIntoView({ block: 'nearest' });
    }
  }
}

/** One list on the right: a sortable table and the picked row's card. */
export class ListPanel {
  constructor(app) {
    this.app = app;
    this.sort = { key: null, dir: 1 };
    this.order = []; // the rows in the order shown
    this.head = h('div.jp-props-head.tk-head');
    this.hcells = h('div.jp-ml-head');
    this.rowsEl = h('div.jp-ml-rows');
    this.table = h('div.jp-ml-table', this.hcells, this.rowsEl);
    this.card = h('div.jp-props-body.tk-card');
    // (0.87.0) the AI filter: only the rows AI control did
    this.tools = h('div.jp-pane-tools.tk-ai-tools');
    this.tools.style.display = 'none';
    this.el = h('div.jp-right', this.head, this.tools, this.table, this.card);
    this.shownList = null;
    this.refresh();
  }

  /** The list on show changed, its rows changed, or the review did: draw it all again (the scroll is kept). */
  refresh() {
    const { model, review } = this.app;
    const l = model?.listOf.get(this.app.listId) || null;
    if (l !== this.shownList) { this.sort = { key: null, dir: 1 }; this.shownList = l; this.table.scrollTop = 0; }
    this.head.replaceChildren();
    this.hcells.replaceChildren();
    this.rowsEl.replaceChildren();
    this.tools.replaceChildren();
    this.tools.style.display = 'none';
    if (!model || !l) {
      this.head.append(model ? 'No list picked' : 'Nothing read yet', h('small', model ? 'Pick a list on the left' : 'Open a drawing set to read it'));
      this.table.style.display = 'none';
      this.order = [];
      this.#card();
      return;
    }
    this.table.style.display = '';
    const nAi = aiCount(l.rows, review);
    if (nAi || this.app.aiOnly) {
      const box = h('input', { type: 'checkbox', checked: !!this.app.aiOnly, onchange: () => this.app.setAiOnly(box.checked) });
      this.tools.append(h('label.jp-chk', { title: 'Show only the rows AI control checked, left out or changed: accept or edit one yourself and it leaves this view' }, box, 'Only what AI did'), h('small.tk-ai', `${nAi} AI`));
      this.tools.style.display = '';
    }
    const c = countOf(l.rows, review);
    const how = l.group === 'schedules' && model.sheets.find((s) => s.n === l.page)?.glyphText ? " · read from the drawing's own fonts and grid lines" : '';
    this.head.append(l.title, h('small', `${l.sheets.join(', ')} · ${units(c.total, l.unit)}${c.check ? ` · ${fmt(c.check)} to check` : ''}${how}`));
    // the columns: the list's own, then the status mark
    const cols = l.columns;
    // (a type word - DIFFUSER, GRILLE - gets the room to read whole in a narrow window; a cell cut short still has its
    // whole text as its tooltip)
    // (round 7: the Sheet column too - a sheet and its view's name were cut to the sheet number and a slash)
    this.table.style.setProperty('--tk-cols', `${cols.map((col, i) => (i === 0 ? 'minmax(64px, 1.4fr)' : col.key === 'type' ? 'minmax(72px, 1.6fr)' : col.key === 'size' || col.key === 'name' || col.key === 'to' || col.key === 'font' || col.key === 'sheets' || col.key === 'sheet' ? 'minmax(0, 1.5fr)' : 'minmax(0, 1fr)')).join(' ')} 38px`);
    for (const col of cols) {
      const b = h('button.jp-ml-hcell', { title: `Sort by ${col.label}`, onclick: () => this.#sortBy(col.key) }, col.label);
      b.classList.toggle('sorted', this.sort.key === col.key);
      b.classList.toggle('desc', this.sort.key === col.key && this.sort.dir < 0);
      this.hcells.append(b);
    }
    this.hcells.append(h('span'));
    // the rows, sorted when a column head was clicked
    let rows = l.rows.map((r, i) => ({ r, i, e: effective(r, review) }));
    if (this.app.aiOnly) rows = rows.filter((x) => x.e.it?.by === 'ai');
    // a list over several sheets: the sheet showing's rows first (round 7: on the second plan sheet the list began with
    // the first one's rows)
    const here = this.app.sheetN;
    if (!this.sort.key && here && l.sheets.length > 1) rows.sort((a, b) => (b.r.page === here) - (a.r.page === here) || a.i - b.i);
    if (this.sort.key) {
      const k = this.sort.key;
      const val = (x) => sortValue(x.e.cells[k]);
      rows.sort((a, b) => {
        const x = val(a), y = val(b);
        const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return (d || a.i - b.i) * this.sort.dir;
      });
    }
    this.order = rows.map((x) => x.r);
    for (const { r, e } of rows) {
      const [cls, mark] = MARK[e.status] || MARK.read;
      const row = h('div.jp-ml-row', { dataset: { id: r.id } },
        cols.map((col) => h('span', { title: String(e.cells[col.key] ?? '') }, String(e.cells[col.key] ?? ''))),
        h('span.jp-sn-mark', { class: `jp-sn-mark${cls ? ` ${cls}` : ''}`, title: e.it?.by === 'ai' ? AI_TIP[e.status] || MARK_TIP[e.status] : MARK_TIP[e.status] }, mark, e.it?.by === 'ai' ? h('small.tk-ai', 'AI') : null));
      if (e.status === 'omitted') row.classList.add('tk-omit');
      row.classList.toggle('selected', r.id === this.app.rowId);
      row.addEventListener('click', () => this.app.pickRow(r.id));
      row.addEventListener('dblclick', () => this.app.pickRow(r.id, { zoom: true }));
      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        this.app.pickRow(r.id);
        popupMenu([
          { label: 'Accept', icon: 'tk-accept', keys: 'A', run: () => this.app.run('accept') },
          { label: 'Edit…', icon: 'tk-edit', keys: 'F2', run: () => this.app.run('edit') },
          { label: 'Ask AI…', icon: 'tk-ask-ai', run: () => this.app.run('ask') },
          '-',
          { label: 'Zoom To', icon: 'zoom-in', run: () => this.app.pickRow(r.id, { zoom: true }) },
          e.it ? { label: 'Use the Reading', icon: 'undo', run: () => this.app.resetRow(r.id) } : null,
        ], ev.clientX, ev.clientY);
      });
      this.rowsEl.append(row);
    }
    if (!rows.length) this.rowsEl.append(h('div.jp-empty-list', this.app.aiOnly ? 'AI control has done nothing in this list now (or you took it over).' : 'Nothing in this list.'));
    this.#card();
    this.markSelected();
  }

  #sortBy(k) {
    this.sort = { key: k, dir: this.sort.key === k ? -this.sort.dir : 1 };
    this.refresh();
  }

  /** Another row picked in the same list: only the marks and the card change. */
  showRow() {
    this.markSelected();
    this.#card();
  }

  /** Marks the picked row and keeps it in sight. */
  markSelected() {
    for (const el of this.rowsEl.querySelectorAll('.jp-ml-row[data-id]')) el.classList.toggle('selected', el.dataset.id === this.app.rowId);
    const sel = this.rowsEl.querySelector('.jp-ml-row.selected');
    if (sel && this.el.offsetParent) {
      const r = sel.getBoundingClientRect();
      const lr = this.table.getBoundingClientRect();
      const headH = this.hcells.getBoundingClientRect().height;
      if (r.top < lr.top + headH || r.bottom > lr.bottom) sel.scrollIntoView({ block: 'nearest' });
    }
  }

  /** The picked row's card: everything read for it, why it needs a look, what was changed, Edit… and Ask AI…. */
  #card() {
    const C = this.card;
    C.replaceChildren();
    const { model, review } = this.app;
    const row = this.app.row();
    if (!row) {
      C.append(h('div.jp-props-empty', model
        ? 'Pick a row to see everything read for it and where it is on its sheet. Rows marked ! need a look: Next Check (N) goes to each in turn.'
        : 'The schedules, counts and duct runs read from the set show here, one list at a time.'));
      return;
    }
    const e = effective(row, review);
    C.append(h('div.jp-props-sec', row.label));
    C.append(h('div.jp-kv', h('span', 'Where'), h('small', row.where || row.sheet)));
    // (round 9, #83) a change since the earlier set: what it is, accepted once the takeoff has it
    if (row.list === 'changes') {
      C.append(h('div.jp-kv', h('span', 'Change'), h('b', row.cells.what)));
      const [mc, mk] = MARK[e.status] || MARK.read;
      C.append(h('div.jp-kv', h('span', 'Status'), h('b', h('span.jp-sn-mark', { class: `jp-sn-mark${mc ? ` ${mc}` : ''}` }, mk), ' ', e.status === 'check' ? 'To bring into the takeoff' : STATUS_WORD[e.status] || e.status)));
      C.append(h('div.jp-props-btns', h('button.jp-btn.small', { title: 'The takeoff has this change now (A)', onclick: () => this.app.run('accept') }, ico('tk-accept'), 'Accept')));
      return;
    }
    const fields = row.fields.length ? row.fields : [];
    const shownKeys = new Set();
    for (const f of fields) {
      shownKeys.add(f.key);
      const was = e.it?.cells && f.key in e.it.cells ? row.cells[f.key] : undefined;
      C.append(h('div.jp-kv', h('span', f.label), h('b', String(e.cells[f.key] ?? '') || '—', was !== undefined ? h('small', ` (read: ${was || 'nothing'})`) : null)));
    }
    // what the list shows that is not edited (the sheet, a run's ends, a device's system)
    for (const [k, label] of [['from', 'From'], ['to', 'To'], ['len', 'Length'], ['sys', 'System'], ['made', 'Made of'], ['neck', 'Neck'], ['how', 'Known by'], ['count', 'Times on the set'], ['font', 'Font']]) {
      if (shownKeys.has(k) || row.cells[k] == null || row.cells[k] === '') continue;
      C.append(h('div.jp-kv', h('span', label), h('b', String(row.cells[k]))));
    }
    const [mcls, mark] = MARK[e.status] || MARK.read;
    C.append(h('div.jp-kv', h('span', 'Status'), h('b', h('span.jp-sn-mark', { class: `jp-sn-mark${mcls ? ` ${mcls}` : ''}` }, mark), ' ', STATUS_WORD[e.status] || e.status)));
    for (const w of e.why || []) C.append(h('div.jp-kv', h('span', 'Check'), h('span.tk-why', w)));
    if (e.it?.by === 'ai') C.append(h('div.jp-kv', h('span', 'AI'), h('small', e.it.ai ? 'changed by AI control: check it, then Accept' : e.status === 'omitted' ? 'left out by AI control' : 'checked by AI control')));
    else if (e.it?.ai?.model) C.append(h('div.jp-kv', h('span', 'AI'), h('small', `answered by ${e.it.ai.model}`)));
    C.append(h('div.jp-props-btns',
      h('button.jp-btn.small', { title: 'Change what was read (F2)', onclick: () => this.app.run('edit') }, ico('tk-edit'), 'Edit…'),
      h('button.jp-btn.small', { title: 'Ask the AI on this PC to read it from the sheet', onclick: () => this.app.run('ask') }, ico('tk-ask-ai'), 'Ask AI…')));
  }
}
