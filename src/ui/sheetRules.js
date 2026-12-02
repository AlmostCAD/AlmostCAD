// SHEET METAL RULES dialog: rules in this design + the library (shop rules saved by the user
// and the neutral standards), the active rule, and an editor for a rule's expressions.
import { h, modal, toast, iconEl, ask } from './dom.js';
import { docRules, libraryRules, newRule, evalRule, RELIEF_SHAPES, CORNER_SHAPES, activeRuleId, STANDARDS, blankField } from '../sheet/rules.js';
import { clone } from '../core/events.js';

const FIELDS = [
  ['thickness', 'Thickness', 'len'], ['kFactor', 'K Factor', 'num'], ['bendRadius', 'Bend Radius', 'len'],
  ['reliefShape', 'Bend Relief Shape', RELIEF_SHAPES], ['reliefWidth', 'Relief Width', 'len'], ['reliefDepth', 'Relief Depth (past bend)', 'len'],
  ['cornerShape', 'Corner Relief', CORNER_SHAPES], ['cornerSize', 'Corner Relief Size', 'len'],
  ['miterGap', 'Miter Gap', 'len'], ['hemGap', 'Closed Hem Gap', 'len'],
  // (0.102.0) blank = the bend math (K and the Closed Hem Gap); a number = what a flat hem's flat pattern loses
  ['hemDeduction', 'Hem Deduction', 'len'],
];

export function openSheetRules(app) {
  const doc = app.doc;
  let rules = clone(docRules(doc));
  let active = doc.data.activeSheetRule || null;
  let selId = active || rules[0]?.id || activeRuleId(doc, app.prefs);
  let shopLib = clone(app.prefs.sheetLibrary || []);
  const libAll = () => libraryRules({ ...app.prefs, sheetLibrary: shopLib });
  const find = (id) => rules.find((r) => r.id === id) || libAll().find((r) => r.id === id) || null;
  const inDesign = (id) => rules.some((r) => r.id === id);

  const left = h('div', { class: 'smr-left' });
  const right = h('div', { class: 'smr-right' });
  const body = h('div', { class: 'smr' }, left, right);

  const fmt = (v) => app.fmtDec(v);
  const evalSafe = (r) => { try { return { ok: true, v: evalRule(doc, r) }; } catch (e) { return { ok: false, err: e.message }; } };

  function renderLeft() {
    left.innerHTML = '';
    const item = (r, where) => {
      const isActive = (active || activeRuleId(doc, app.prefs)) === r.id && where === 'design';
      const row = h('div', { class: `smr-item${r.id === selId ? ' sel' : ''}`, onclick: () => { selId = r.id; renderLeft(); renderRight(); } },
        h('span', { class: `radio${isActive ? ' on' : ''}`, title: 'Active rule for new sheet metal bodies' }),
        h('span', { class: 'smr-name' }, r.name),
        h('span', { class: 'smr-t' }, (() => { const e = evalSafe(r); return e.ok ? fmt(e.v.T) : '!'; })()));
      row.ondblclick = () => { if (where === 'design') { active = r.id; renderLeft(); } };
      return row;
    };
    left.append(h('div', { class: 'smr-head' }, 'IN THIS DESIGN'));
    if (!rules.length) left.append(h('div', { class: 'smr-empty' }, 'No rules yet — new sheet metal bodies copy the active library rule here.'));
    for (const r of rules) left.append(item(r, 'design'));
    left.append(h('div', { class: 'smr-btns' },
      h('button', { class: 'btn small', onclick: () => { const r = newRule(find(selId) || null, `${find(selId)?.name || 'Rule'} copy`); rules.push(r); selId = r.id; renderLeft(); renderRight(); } }, iconEl('plus'), 'New'),
      h('button', { class: 'btn small', disabled: !inDesign(selId), onclick: () => { active = selId; renderLeft(); } }, 'Set Active'),
      h('button', { class: 'btn small', disabled: !inDesign(selId), onclick: async () => {
        const used = doc.features.some((f) => f.rule === selId);
        if (used && (await ask('Delete rule', 'Features use this rule. Delete it anyway? They will fall back to the active rule.', [{ key: 'del', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }])) !== 'del') return;
        rules = rules.filter((r) => r.id !== selId);
        if (active === selId) active = rules[0]?.id || null;
        selId = rules[0]?.id || libAll()[0].id;
        renderLeft(); renderRight();
      } }, iconEl('trash'), 'Delete')));
    // library grouped by material
    left.append(h('div', { class: 'smr-head' }, 'LIBRARY', h('span', { class: 'smr-sub' }, STANDARDS.verify ? ' · neutral defaults, verify K' : '')));
    const groups = new Map();
    for (const r of libAll()) {
      const g = r.source === 'shop' ? 'Shop rules' : r.material || 'Other';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(r);
    }
    for (const [g, list] of groups) {
      const det = h('details', { class: 'smr-group', open: list.some((r) => r.id === selId) || g === 'Shop rules' });
      det.append(h('summary', null, `${g} (${list.length})`));
      for (const r of list) det.append(item(r, 'library'));
      left.append(det);
    }
  }

  function renderRight() {
    right.innerHTML = '';
    const r = find(selId);
    if (!r) return;
    const editable = inDesign(r.id);
    const res = evalSafe(r);
    right.append(h('div', { class: 'smr-title' },
      editable ? h('input', { class: 'inp smr-nameinp', value: r.name, oninput: (e) => { r.name = e.target.value; renderLeftSoon(); } }) : h('span', null, r.name),
      h('span', { class: `smr-badge ${editable ? 'design' : r.source}` }, editable ? 'In this design' : r.source === 'shop' ? 'Shop library' : 'Standard')));
    const grid = h('div', { class: 'smr-grid' });
    grid.append(h('label', null, 'Material'), editable ? h('input', { class: 'inp', value: r.material || '', oninput: (e) => { r.material = e.target.value; } }) : h('span', { class: 'smr-val' }, r.material || ''), h('span'));
    for (const [k, label, kind] of FIELDS) {
      grid.append(h('label', null, label));
      if (Array.isArray(kind)) {
        const sel = h('select', { class: 'inp', disabled: !editable }, kind.map(([v, l]) => h('option', { value: v }, l)));
        sel.value = r[k] || kind[0][0];
        sel.onchange = () => { r[k] = sel.value; };
        grid.append(sel, h('span'));
        continue;
      }
      const val = h('span', { class: 'smr-eval' });
      const inp = h('input', { class: 'inp', value: String(r[k] ?? STANDARDS.templates[k] ?? ''), disabled: !editable, spellcheck: 'false' });
      const upd = () => {
        const e = evalSafe(r);
        if (!e.ok) { val.textContent = ''; inp.classList.add('bad'); inp.title = e.err; return; }
        inp.classList.remove('bad'); inp.title = '';
        const map = { thickness: e.v.T, kFactor: e.v.K, bendRadius: e.v.R, reliefWidth: e.v.reliefW, reliefDepth: e.v.reliefD, cornerSize: e.v.cornerSize, miterGap: e.v.miterGap, hemGap: e.v.hemGap, hemDeduction: e.v.hemD };
        // a blank Hem Deduction keeps the bend math
        if (k === 'hemDeduction' && blankField(r[k])) { val.textContent = 'bend math'; return; }
        val.textContent = kind === 'num' ? String(map[k]) : fmt(map[k]);
      };
      inp.oninput = () => { r[k] = inp.value; upd(); refreshAll(); };
      grid.append(inp, val);
      upd();
      fieldUpdaters.push(upd);
    }
    right.append(grid);
    if (!res.ok) right.append(h('div', { class: 'msg error' }, iconEl('error'), h('span', null, res.err)));
    const btns = h('div', { class: 'smr-btns' });
    if (!editable) {
      btns.append(h('button', { class: 'btn small primary', onclick: () => { const c = { ...clone(r), source: 'design', from: r.id }; rules.push(c); selId = c.id; if (!active) active = c.id; renderLeft(); renderRight(); } }, 'Copy to Design'));
    } else {
      btns.append(h('button', { class: 'btn small', onclick: () => {
        const idx = shopLib.findIndex((x) => x.id === r.id);
        const copy = { ...clone(r) }; delete copy.source; delete copy.from;
        if (idx >= 0) shopLib[idx] = copy; else shopLib.push(copy);
        toast(`"${r.name}" saved to your shop library`, 'ok', 2200);
        renderLeft();
      } }, 'Save to Shop Library'));
    }
    if (r.source === 'shop' && !editable) {
      btns.append(h('button', { class: 'btn small', onclick: () => { shopLib = shopLib.filter((x) => x.id !== r.id); selId = rules[0]?.id || libAll()[0].id; renderLeft(); renderRight(); } }, 'Remove from Shop Library'));
    }
    right.append(btns);
    right.append(h('div', { class: 'smr-note' }, 'Expressions may use thickness, bendRadius and your parameters. K factor is a starting value — confirm it with a test bend on your brake and save the measured rule to your shop library.'));
  }
  const fieldUpdaters = [];
  const refreshAll = () => { for (const u of fieldUpdaters) u(); };
  let leftTimer = null;
  const renderLeftSoon = () => { clearTimeout(leftTimer); leftTimer = setTimeout(renderLeft, 200); };

  renderLeft();
  renderRight();
  modal({
    title: 'SHEET METAL RULES', body, width: 860, cls: 'smr-modal',
    buttons: [
      { label: 'OK', primary: true, action: async () => {
        for (const r of rules) { const e = evalSafe(r); if (!e.ok) { toast(`${r.name}: ${e.err}`, 'error', 5000); return false; } }
        app.prefs.sheetLibrary = shopLib;
        app.savePrefs();
        await app.commit('Sheet Metal Rules', (d) => { d.data.sheetRules = rules; d.data.activeSheetRule = active; }, 0);
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
}
