// The Hanger Tables window: where a shop types in the hanger tables it works from (spacings, rod and strap sizes, loads,
// trapeze members, struts, gauge weights and the limits their notes give). AlmostCAD carries none of them: the numbers are
// the shop's own, kept in its settings folder (hangertables.js), and the hanger tools refuse until they are there.
// Import reads a hanger tables file, Export writes one, Save checks what is typed and keeps it, Clear puts it away.
import { h, iconEl, modal, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import {
  tablesToRows, rowsToTables, validateHangerTables, parseHangerTables, saveHangerTables, clearHangerTables,
  getHangerTables, hangerTablesState, hangerTablesWhy, blankHangerTables, HANGER_TABLES_FILE,
} from './hangertables.js';

const stop = (e) => { if (e.key !== 'Escape') e.stopPropagation(); };
const hint = (t) => h('div', { class: 'sl-hint' }, t);
const FILTERS = [{ name: 'Hanger tables (*.json)', extensions: ['json'] }];

/** The limits' words, in the order the window lists them: [key, label, hint]. */
export const LIMIT_FIELDS = [
  ['defaultLbSf', 'Sheet weight, pounds per square foot', 'Used when a duct has no gauge to look up (the weight your tables are figured with).'],
  ['insulationLbSf', 'Insulation weight, pounds per square foot', 'Added to a duct\'s weight when it is insulated.'],
  ['wideDuctIn', 'Wide duct from, inches', 'Optional. Past this width the half perimeter is held to a multiple of the width.'],
  ['halfPerWidth', 'That multiple', 'Optional. Used with the width above.'],
  ['strapMaxDuctIn', 'Widest duct for straps, inches', 'Optional. Strap hangers are not used on rectangular duct wider than this.'],
  ['rodOutMaxIn', 'Farthest a trapeze\'s rods stand off the duct, inches', 'Optional.'],
];

/**
 * An editable grid over `rows` (arrays of strings, changed in place as the person types).
 * `cols`: the column heads. `blank`: a new row's cells (default: empty cells).
 */
function grid(cols, rows, { addLabel = 'Add a Row', aria = 'Table', fixedRows = false, onRows } = {}) {
  const table = h('table', { class: 'ptable ht-grid' });
  const wrap = h('div', { class: 'ptable-wrap' }, table);
  const render = () => {
    const head = h('tr', null, ...cols.map((c) => h('th', null, c)), fixedRows ? null : h('th', null, ''));
    table.replaceChildren(head, ...rows.map((r, i) => {
      const cells = cols.map((c, j) => {
        const el = h('input', { class: 'inp ht-cell', value: r[j] ?? '', spellcheck: 'false', 'aria-label': `${aria}, row ${i + 1}, ${c}` });
        el.addEventListener('keydown', stop);
        el.addEventListener('input', () => { r[j] = el.value; });
        return h('td', null, el);
      });
      const del = fixedRows ? null : h('td', null, h('button', { class: 'btn small', title: 'Delete this row', 'aria-label': `Delete row ${i + 1}`,
        onclick: () => { rows.splice(i, 1); render(); onRows?.(); } }, iconEl('trash')));
      return h('tr', null, ...cells, del);
    }));
  };
  render();
  const add = fixedRows ? null : h('button', { class: 'btn', onclick: () => { rows.push(cols.map(() => '')); render(); onRows?.(); table.querySelector('tr:last-child input')?.focus(); } }, addLabel);
  return { el: h('div', null, wrap, add ? h('div', { class: 'dw-inline' }, add) : null), render };
}

/** The window. `g`: the grids (tablesToRows); tabs show what `g` holds when they are opened. */
export function hangerTablesWindow(app, { onSaved } = {}) {
  let g = tablesToRows(getHangerTables() || blankHangerTables());
  const status = h('div', { class: 'ht-status', role: 'status' });
  const problems = h('div', { class: 'ht-problems', role: 'alert' });
  const pane = h('div', { class: 'ht-pane' });
  let tab = 'rect';

  const showStatus = () => {
    const st = hangerTablesState().state;
    status.textContent = st === 'ok' ? 'Your hanger tables are in force.' : st === 'bad' ? `The saved file cannot be used: ${hangerTablesWhy()}` : 'No hanger tables yet. Type yours in, or Import a file, then Save. The hanger tools stay off until then.';
    status.classList.toggle('bad', st !== 'ok');
  };
  const say = (errors) => {
    problems.replaceChildren(...(errors || []).map((e) => h('div', null, e)));
  };

  const field = (label, el, tip) => h('div', { class: 'drow' }, h('label', null, label), el, tip ? hint(tip) : null);

  const tabs = {
    rect: ['Rectangular', () => {
      const spacings = g.rectSpacings;
      const spacingRow = h('div', { class: 'dw-inline ht-spacings' });
      const body = h('div');
      const draw = () => {
        spacingRow.replaceChildren(h('span', null, 'Hanger spacings, feet:'), ...spacings.map((s, i) => {
          const el = h('input', { class: 'inp ht-cell ht-short', value: s, spellcheck: 'false', 'aria-label': `Spacing ${i + 1}, feet` });
          el.addEventListener('keydown', stop);
          el.addEventListener('input', () => { spacings[i] = el.value; });
          return el;
        }),
        h('button', { class: 'btn small', title: 'Add a spacing column', onclick: () => { spacings.push(''); for (const r of g.rect) r.push(''); draw(); } }, '+'),
        h('button', { class: 'btn small', title: 'Remove the last spacing column', disabled: spacings.length ? null : '', onclick: () => { if (spacings.length) { spacings.pop(); for (const r of g.rect) r.pop(); draw(); } } }, '−'));
        const cols = ['Half perimeter, inches', ...spacings.map((s, i) => `At spacing ${i + 1}${String(s).trim() ? ` (${s} ft)` : ''}`)];
        body.replaceChildren(grid(cols, g.rect, { addLabel: 'Add a Half Perimeter', aria: 'Rectangular duct' }).el);
      };
      draw();
      return [hint('Rectangular duct: a row for each half perimeter, and in each spacing column what hangs it, written strap / support, for example "1x22 / 3/8" (a strap size, then a rod size), "- / 1/2" (no strap) or "1x22 / w10" (a wire).'), spacingRow, body];
    }],
    round: ['Round', () => [
      hint('Round duct: one hanger spacing, and a row for each diameter range (the largest diameter the row serves): how many rods and their size, how many straps and their size, and optionally a wire.'),
      field('Hanger spacing, feet', Object.assign(h('input', { class: 'inp ht-short', value: g.roundSpacing, spellcheck: 'false', 'aria-label': 'Round duct hanger spacing, feet', onkeydown: stop, oninput: (e) => { g.roundSpacing = e.target.value; } }))),
      grid(['Up to diameter, inches', 'Rods', 'Rod size', 'Straps', 'Strap size', 'Wire'], g.round, { addLabel: 'Add a Diameter', aria: 'Round duct' }).el,
    ]],
    loads: ['Loads', () => [
      hint('What each rod, wire and strap size is allowed to carry, in pounds.'),
      h('div', { class: 'ht-cols' },
        h('div', null, h('h4', null, 'Rods'), grid(['Rod size', 'Load, lb'], g.rodLoads, { addLabel: 'Add a Rod', aria: 'Rod loads' }).el),
        h('div', null, h('h4', null, 'Wire'), grid(['Wire', 'Load, lb'], g.wireLoads, { addLabel: 'Add a Wire', aria: 'Wire loads' }).el),
        h('div', null, h('h4', null, 'Straps'), grid(['Strap', 'Load, lb'], g.strapLoads, { addLabel: 'Add a Strap', aria: 'Strap loads' }).el)),
    ]],
    trapeze: ['Trapeze', () => {
      const body = h('div');
      const draw = () => {
        const keys = g.members.map((m) => String(m[0] ?? '').trim()).filter(Boolean);
        body.replaceChildren(
          h('h4', null, 'Members'),
          hint('The angles, channels or other members a trapeze is made of, shortest first: a key (a short name used as the column below), its name, and its height in inches.'),
          grid(['Key', 'Name', 'Height, inches'], g.members, { addLabel: 'Add a Member', aria: 'Trapeze members', onRows: draw }).el,
          h('h4', null, 'Loads'),
          hint('A row for each span, in inches: the load in pounds each member carries over that span.'),
          grid(['Span, inches', ...keys], g.trapeze.map((r) => { while (r.length < keys.length + 1) r.push(''); return r; }), { addLabel: 'Add a Span', aria: 'Trapeze loads' }).el);
      };
      draw();
      // a key typed in the members changes the load columns: they are redrawn when the person leaves the member's key
      body.addEventListener('change', (e) => { if (e.target.closest?.('.ptable')?.previousSibling === null || /Trapeze members/.test(e.target.getAttribute('aria-label') || '')) draw(); });
      return [body];
    }],
    struts: ['Struts', () => [
      hint('Strut channels used for trapeze or support: a name, its height in inches, and the trapeze member keys it can stand in for (separated by commas).'),
      grid(['Name', 'Height, inches', 'Stands in for (member keys)'], g.struts, { addLabel: 'Add a Strut', aria: 'Struts' }).el,
    ]],
    gauges: ['Gauges and limits', () => [
      h('h4', null, 'Gauge weights'),
      hint('Optional. The weight of sheet metal by gauge, in pounds per square foot. A gauge not listed is worked out from its thickness.'),
      grid(['Gauge', 'Weight, lb per sq ft'], g.gauges, { addLabel: 'Add a Gauge', aria: 'Gauge weights' }).el,
      h('h4', null, 'Limits'),
      hint('The limits your tables\' notes give. The first two are needed.'),
      ...LIMIT_FIELDS.map(([k, label, tip]) => field(label, h('input', { class: 'inp ht-short', value: g.limits[k] ?? '', spellcheck: 'false', 'aria-label': label, onkeydown: stop, oninput: (e) => { g.limits[k] = e.target.value; } }), tip)),
    ]],
  };

  const seg = h('div', { class: 'seg ht-tabs', role: 'tablist' });
  const show = (k) => {
    tab = k;
    for (const b of seg.children) { const on = b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    pane.replaceChildren(...tabs[k][1]());
  };
  for (const k of Object.keys(tabs)) seg.append(h('button', { class: k === tab ? 'on' : '', role: 'tab', 'data-tab': k, 'aria-selected': String(k === tab), onclick: () => show(k) }, tabs[k][0]));

  /** What is typed, as a tables object (checked: the sentences say what is wrong). */
  const typed = () => {
    const r = validateHangerTables(rowsToTables(g));
    say(r.errors);
    return r;
  };

  const importBtn = h('button', { class: 'btn', title: 'Read a hanger tables file' }, 'Import…');
  importBtn.addEventListener('click', async () => {
    let f;
    try { f = await host.importFile({ filters: FILTERS }); } catch (e) { say([`The file could not be opened (${e.message}).`]); return; }
    if (!f) return;
    const r = parseHangerTables(f.text);
    if (!r.ok) { say([`${f.name}: ${r.errors[0]}`, ...r.errors.slice(1)]); return; }
    g = tablesToRows(r.tables);
    say([]);
    show(tab);
    toast(`Read ${f.name}. Click Save to keep it.`);
  });
  const exportBtn = h('button', { class: 'btn', title: 'Write what is typed to a hanger tables file' }, 'Export…');
  exportBtn.addEventListener('click', async () => {
    const r = typed();
    if (!r.ok) return;
    try {
      const out = await host.exportFile({ defaultName: HANGER_TABLES_FILE, data: `${JSON.stringify(r.tables, null, 2)}\n`, filters: FILTERS });
      if (out) toast(`Wrote ${String(out).split(/[\\/]/).pop()}`);
    } catch (e) { say([`The file could not be written (${e.message}).`]); }
  });
  let armed = false;
  const clearBtn = h('button', { class: 'btn', title: 'Put the saved hanger tables away; the hanger tools stop until new ones are saved' }, 'Clear');
  clearBtn.addEventListener('click', async () => {
    if (!armed) { armed = true; clearBtn.textContent = 'Click again to clear'; setTimeout(() => { armed = false; clearBtn.textContent = 'Clear'; }, 4000); return; }
    armed = false; clearBtn.textContent = 'Clear';
    try {
      await clearHangerTables(host);
      g = tablesToRows(blankHangerTables());
      say([]); showStatus(); show(tab);
      onSaved?.(null);
      toast('Hanger tables cleared');
    } catch (e) { say([`The tables could not be cleared (${e.message}).`]); }
  });

  const body = h('div', { class: 'ht-dlg' }, status, seg, pane, problems, h('div', { class: 'dw-inline' }, importBtn, exportBtn, clearBtn),
    hint('These are your shop\'s numbers, from your own hanger tables. AlmostCAD keeps them in its settings folder and does not carry any.'));
  showStatus();
  show(tab);

  const m = modal({
    title: 'HANGER TABLES', width: 860, cls: 'ht-modal', body,
    buttons: [
      { label: 'Save', primary: true, action: async () => {
        const r = typed();
        if (!r.ok) return false;
        try {
          const t = await saveHangerTables(host, r.tables);
          onSaved?.(t);
          toast('Hanger tables saved');
        } catch (e) { say(e.errors || [e.message]); return false; }
        return true;
      } },
      { label: 'Close' },
    ],
  });
  return { ...m, rows: () => g, show, typed };
}

/** The command: TAKEOFF > Hangers > Hanger Tables…, and the drawing's. */
export function hangerTablesCmd(app) {
  return hangerTablesWindow(app, { onSaved: () => { app.takeoffWs?.refresh?.(); app.drawingWs?.render?.(); } });
}
