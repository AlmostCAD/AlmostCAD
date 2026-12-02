// BUILDING's editing commands (0.106.0, part B3): MODIFY's Move, Copy, Rotate and Delete, Types…, Edit Type… and Edit Levels…, each handed
// the workspace (`ws`). What each one means as engine commands is editlogic.js (through aitool.js, the AI tool's own code: a person's click
// and an AI's call make the same record); here is only what the person sees: the pick, the base point and the target, the ghost, the value
// boxes, the dialogs and the words. Every change runs through `app.buildingLive.run`: Live and the design's log in ONE undo step.
// A shape (drawn from the file as it is) is no engine element: Delete hides it and Move shifts it, both kept with the design in the same step.
import { h, toast, modal, ask, promptText, iconEl } from '../ui/dom.js';
import { registerMakers } from './tools.js';
import * as D from './drawtools.js';
import { moveRequest, copyRequest, rotateRequest, deleteRequest, modelPt, typeRows, typeChoices, typeEditRequest, typeDuplicateRequest, typeDeleteRequest, levelsRequest, shapeMover, shapeHider, plural, TYPE_GROUPS } from './editlogic.js';
import { typesOf } from './aitool.js';
import { MM_PER_IN } from './read.js';

const { SAY } = D;
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;

const hostOf = (ws) => ws.app.buildingLive;
/** The picked ids split into the engine's elements and the shapes (no engine element). */
function split(ws, ids = ws.pickedIds()) {
  const info = hostOf(ws)?.live?.building().info || {};
  const real = [], shapes = [];
  for (const id of ids) (info[id]?.real === false ? shapes : real).push(id);
  return { real, shapes };
}
const ctxOf = (ws, preview = false) => D.planCtx(hostOf(ws).live, ws.level, { preview });
const lenIn = (ws, text) => ws.app.doc.evalExpr(String(text), 'length');
/** Runs a request's command as one step; false (and the words toasted) when it is refused. */
async function commit(ws, q, { shapes = null, ok = null } = {}) {
  const r = await hostOf(ws).run(q?.cmd || null, q?.label || 'Change building', { shapes });
  if (!r.ok) { toast(r.message || 'It could not be made', 'error', 5000); return false; }
  // (a shape's own move or hide is laid on the display when it is made: the live model did not change for it)
  if (shapes) { ws.shapeSig = JSON.stringify(ws.data?.shapeEdits || {}); await ws.settled(); ws.rebuildFromLive(); }
  if (ok) toast(ok, 'info', 3500);
  return true;
}

// ═════════════════════════════════════ Move, Copy, Rotate ═════════════════════════════════════
function editTool(mode) {
  return (T, pctx) => {
    const ws = T.ws;
    const verb = mode === 'rotate' ? 'turn' : mode;
    const t = {
      altKeeps: mode === 'move',
      ready: ws.pickedIds().length > 0,
      copies: 0,
      info: mode === 'rotate'
        ? 'Click the point to turn about, then where the angle starts and where it ends, or type the angle. Doors and windows turn with their wall.'
        : mode === 'copy'
          ? 'Click the point to copy from, then where each copy goes (or type how far). Doors and windows go with their wall; Enter or Esc ends.'
          : 'Click the point to move from, then where to (or type how far). Doors and windows go with their wall; Alt leaves what is joined.',
      picking: () => !t.ready,
      from: () => (t.pts.length ? t.pts[mode === 'rotate' ? 0 : t.pts.length - 1] : null),
      hudTyped: () => T.hud.values().some((v) => v.typed && !v.bad),
      // the picks' kinds: shapes go with a move, and nothing else
      ids: () => ws.pickedIds(),
      deg() {
        const v = T.hud.active ? T.hud.values() : [];
        const typed = v.find((x) => x.typed && !x.bad);
        if (typed) return typed.value;
        if (t.pts.length >= 2 && t.cur) return D.bearing(t.pts[0], t.cur.p) - D.bearing(t.pts[0], t.pts[1]);
        return 0;
      },
      hudFields() {
        if (!t.ready || !t.pts.length || !t.cur) return null;
        if (mode === 'rotate') return [{ label: 'Angle', value: `${round(t.deg())} deg`, kind: 'angle' }];
        return [{ label: 'Length', value: ws.fmt.long(t.cur.length ?? 0), kind: 'length' }, { label: 'Angle', value: `${round(t.cur.angle ?? 0)} deg`, kind: 'angle' }];
      },
      adjust(s) {
        const from = t.pts[0];
        if (!from || mode === 'rotate') return { ...s, alt: s.alt };
        const hp = D.hudPoint(from, s.p, T.hud.active ? T.hud.values() : []);
        return { ...s, p: hp.typed ? hp.p : s.p, length: hp.typed ? hp.length : Math.hypot(s.p[0] - from[0], s.p[1] - from[1]), angle: hp.typed ? hp.angle : D.bearing(from, s.p), typed: hp.typed };
      },
      paint(draw, c) {
        const z = T.z;
        for (const p of t.pts) draw.mark([p[0], p[1], z]);
        if (t.pts.length) {
          if (mode === 'rotate') { if (t.pts.length >= 2) draw.line([[t.pts[0][0], t.pts[0][1], z], [t.pts[1][0], t.pts[1][1], z]], { marks: false }); draw.line([[t.pts[0][0], t.pts[0][1], z], [c.p[0], c.p[1], z]], { marks: false }); } else draw.line([[t.pts[0][0], t.pts[0][1], z], [c.p[0], c.p[1], z]], { marks: false });
        }
        draw.mark([c.p[0], c.p[1], z]);
      },
      /** What the cursor would do now: the engine command and the shapes' share. null while there is no target. */
      request(ctx2) {
        const ids = t.ids();
        const { real, shapes } = split(ws, ids);
        const O = T.O;
        if (!t.pts.length || !t.cur) return null;
        let q = null, share = null, notes = [];
        if (mode === 'rotate') {
          if (t.pts.length < 1) return null;
          if (shapes.length && !real.length) throw new D.ToolRefusal('A shape cannot be turned: delete it and draw it again');
          if (real.length) { q = rotateRequest(ctx2, real, modelPt(t.pts[0], O), t.deg()); notes = q.notes || []; }
          return { q, share, notes };
        }
        const d = [t.cur.p[0] - t.pts[0][0], t.cur.p[1] - t.pts[0][1]];
        if (mode === 'copy') {
          if (!real.length) throw new D.ToolRefusal('A shape is not copied: it is drawn from the file as it is');
          q = copyRequest(ctx2, real, d);
          notes = [...(q.notes || []), ...(shapes.length ? ['Shapes are not copied'] : [])];
          return { q, share, notes };
        }
        if (real.length) { q = moveRequest(ctx2, real, d, { disjoin: !!t.cur.alt }); notes = q.notes || []; }
        if (shapes.length) share = shapeMover(shapes, d);
        return { q, share, notes };
      },
      build(ctx2) {
        const r = t.request(ctx2);
        if (!r || !r.q) return null;
        return r.q;
      },
      async click(c) {
        if (!t.ready) return;
        const p = c.p;
        const need = mode === 'rotate' ? 3 : 2;
        // the base point (and a rotation's reference direction) is a click; the last one makes the change
        if (mode === 'rotate' && t.pts.length === 1 && !t.hudTyped()) {
          if (Math.hypot(p[0] - t.pts[0][0], p[1] - t.pts[0][1]) < 1) { toast(SAY.tooShort.replace('draw it', 'turn it'), 'info', 2000); return; }
          t.pts.push(p); T.hud.hide(); T.refreshTool(); return;
        }
        if (t.pts.length < (mode === 'rotate' ? 1 : 1)) { t.pts.push(p); T.hud.hide(); T.refreshTool(); return; }
        if (mode !== 'rotate' && !t.hudTyped() && Math.hypot(p[0] - t.pts[0][0], p[1] - t.pts[0][1]) < 0.01) { toast('Click away from the first point to move it', 'info', 2000); return; }
        let r;
        try { r = t.request(D.planCtx(T.host.live, T.level)); } catch (e) { toast(e.message, 'error', 5000); return; }
        if (!r || (!r.q && !r.share)) return;
        const typedMove = T.hud.active;
        T.hud.hide();
        const done = await commit(ws, r.q, { shapes: r.share });
        if (!done) return;
        for (const n of r.notes || []) toast(n, 'info', 3500);
        if (mode === 'copy') {
          t.copies++;
          T.draw.clear(); T.clearGhost(); T.refreshTool();
          return;
        }
        T.end();
        void need; void typedMove;
      },
      finish() {
        if (!t.ready) {
          if (!ws.pickedIds().length) { toast(SAY.pickFirst(mode === 'rotate' ? 'rotate' : mode), 'info', 2500); return; }
          t.ready = true; T.refreshTool(); return;
        }
        if (mode === 'copy' && t.copies) { T.end(); return; }
        if (!t.pts.length) toast(`Click the point to ${mode === 'rotate' ? 'turn about' : `${mode} from`} first`, 'info', 2500);
      },
      onEsc() {
        if (mode === 'copy' && t.copies) { T.end(); return true; }
        if (t.pts.length) { t.pts = []; T.hud.hide(); T.clearGhost(); return true; }
        return false;
      },
      reset() { /* (onEsc takes it) */ },
      hint(c) {
        if (!t.ready) {
          const n = ws.pickedIds().length;
          return n ? `${plural(n, 'element')} picked: Enter takes them (Shift adds, or drag a window); Esc stops` : `Pick what to ${mode === 'rotate' ? 'turn' : mode}: click it (Shift adds, or drag a window), then Enter; Esc stops`;
        }
        if (mode === 'rotate') {
          if (!t.pts.length) return 'Rotate: click the point to turn about; Esc stops';
          if (t.pts.length === 1) return 'Click where the angle starts, or type the angle and Enter; Esc goes back';
          return `${round(t.deg())}° — click turns it there, or type the angle (Shift: straight); Esc goes back`;
        }
        if (!t.pts.length) {
          if (mode === 'copy' && t.copies) return `${plural(t.copies, 'copy', 'copies')} made: click where the next one goes (or type how far), Enter or Esc ends`;
          return `${mode === 'copy' ? 'Copy' : 'Move'}: click the point to ${mode} from (a wall's end, a corner); Esc stops`;
        }
        const len = c ? ws.fmt.long(c.length ?? 0) : '';
        const lead = mode === 'copy' && t.copies ? `${plural(t.copies, 'copy', 'copies')} made: ` : '';
        return `${lead}${len} — click puts ${mode === 'copy' ? 'a copy' : 'it'} there, or type how far (Shift: straight${mode === 'move' ? '; Alt: leave what is joined' : ''}); ${mode === 'copy' && t.copies ? 'Enter or Esc ends' : 'Esc goes back'}`;
      },
    };
    void verb; void pctx;
    return t;
  };
}
registerMakers({ move: editTool('move'), copy: editTool('copy'), rotate: editTool('rotate') });

const startTool = (id) => async (ws) => {
  if (!ws.data) { toast('Start a building first (BUILDING > OPEN > New Building)', 'info', 3000); return false; }
  return ws.tools.start(id);
};
export const startMove = startTool('move');
export const startCopy = startTool('copy');
export const startRotate = startTool('rotate');

// ═════════════════════════════════════ Delete ═════════════════════════════════════
/** Deletes what is picked: the elements with what hangs on them (a wall takes its doors and windows; a door alone leaves the wall), the
 *  shapes hidden. One undo step; the words say what went. */
export async function deletePicked(ws) {
  const ids = ws.pickedIds();
  if (!ids.length) { toast(SAY.pickFirst('delete'), 'info', 2500); return false; }
  if (!hostOf(ws)?.live) { await hostOf(ws)?.ensure(); }
  return deleteIds(ws, ids);
}
export async function deleteIds(ws, ids) {
  const { real, shapes } = split(ws, ids);
  let q = null, words = '';
  try {
    if (real.length) {
      q = deleteRequest(ctxOf(ws), real);
      words = q.words;
      const info = hostOf(ws).live.building().info;
      if (real.every((id) => ['door', 'window'].includes(info[id]?.kind))) words += ': the wall stays whole';
    }
  } catch (e) { toast(e.message, 'error', 5000); return false; }
  if (shapes.length) words = real.length ? `${words} and ${plural(shapes.length, 'shape')}` : `Deleted ${plural(shapes.length, 'shape')}`;
  const label = real.length ? q.label : `Delete ${shapes.length === 1 ? 'shape' : `${shapes.length} shapes`}`;
  return commit(ws, q ? { ...q, label: shapes.length ? `${q.label} and ${plural(shapes.length, 'shape')}` : q.label } : { label }, { shapes: shapes.length ? shapeHider(shapes) : null, ok: words });
}

/** Moves shapes only (the menu's Move on a shape, the engine has none): used by a tool that holds nothing else. */
export const shapeIdsOf = (ws, ids) => split(ws, ids).shapes;

// ═════════════════════════════════════ shared dialog pieces ═════════════════════════════════════
const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
const press = (dlg) => dlg?.el?.querySelector('.modal-foot .btn.primary')?.click();
const noBuilding = (ws) => {
  if (!ws.data) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return true; }
  return false;
};

// ═════════════════════════════════════ Edit Levels… ═════════════════════════════════════
export function editLevelsDialog(ws) {
  if (noBuilding(ws)) return null;
  const live = hostOf(ws).live;
  if (!live) { hostOf(ws).ensure().then(() => editLevelsDialog(ws)); return null; }
  const L = ws.fmt.long;
  const levels = live.building().levels.map((l) => ({ id: l.id, name: l.name, text: L(l.elevationMm / MM_PER_IN), shown: L(l.elevationMm / MM_PER_IN) }));
  const rows = levels.map((l) => ({ ...l }));
  const tbody = h('tbody');
  const addName = h('input', { class: 'inp', placeholder: 'Name', spellcheck: 'false', 'aria-label': 'New level name' });
  const addElev = h('input', { class: 'inp', placeholder: 'Elevation', spellcheck: 'false', 'aria-label': 'New level elevation' });
  let dlg = null;
  const render = () => {
    tbody.replaceChildren();
    rows.forEach((r, i) => {
      const nm = h('input', { class: 'inp', value: r.name, spellcheck: 'false', 'aria-label': `Level ${i + 1} name` });
      const el = h('input', { class: 'inp', value: r.text, spellcheck: 'false', 'aria-label': `${r.name} elevation` });
      nm.addEventListener('input', () => { r.name = nm.value; });
      el.addEventListener('input', () => { r.text = el.value; el.classList.remove('bad'); });
      for (const b of [nm, el]) b.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); press(dlg); } });
      const del = h('button', { class: 'btn small', title: 'Delete', 'aria-label': `Delete ${r.name}`, onclick: () => { rows.splice(i, 1); render(); } }, iconEl('trash'));
      r.elem = el;
      tbody.append(h('tr', null, h('td', null, nm), h('td', null, el), h('td', null, del)));
    });
    const add = h('button', { class: 'btn small', onclick: () => {
      const name = addName.value.trim();
      if (!name) { addName.classList.add('bad'); toast('A level needs a name', 'error', 3000); return; }
      addName.classList.remove('bad');
      rows.push({ name, text: addElev.value.trim() || L((Math.max(...rows.map((x) => { try { return lenIn(ws, x.text); } catch { return 0; } }), 0) || 0) + 120), shown: null });
      addName.value = ''; addElev.value = '';
      render();
    } }, iconEl('plus'), ' Add');
    tbody.append(h('tr', { class: 'add' }, h('td', null, addName), h('td', null, addElev), h('td', null, add)));
  };
  render();
  const table = h('table', { class: 'ptable' }, h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Elevation'), h('th', null, ''))), tbody);
  dlg = modal({
    title: 'EDIT LEVELS', width: 460, cls: 'bd-types',
    body: h('div', { class: 'tk-dlg' }, h('div', { class: 'ptable-wrap' }, table),
      h('div', { class: 'sl-hint' }, 'Levels are listed low to high. A level\'s plan is cut above its floor; walls that run up to a level follow it when its floor moves; deleting a level takes its walls, doors, rooms and the rest with it (Undo brings them back).')),
    buttons: [
      { label: 'Set Levels', primary: true, action: async () => {
        const out = [];
        for (const r of rows) {
          let v;
          try {
            // a floor height left as it was reads exactly as it was (the box shows it rounded to the design's precision)
            v = r.shown && r.text === r.shown ? live.building().levels.find((l) => l.id === r.id).elevationMm / MM_PER_IN : lenIn(ws, r.text);
            if (!Number.isFinite(v)) throw new Error(`${r.name}: give the height of its floor (such as 10'-0")`);
          } catch (e) { r.elem?.classList.add('bad'); toast(e.message, 'error', 4000); return false; }
          out.push({ id: r.id, name: r.name, elevationIn: v });
        }
        let q;
        try { q = levelsRequest(ctxOf(ws), out); } catch (e) { toast(e.message, 'error', 5000); return false; }
        if (q.same) return true;
        return commit(ws, q);
      } },
      { label: 'Cancel' },
    ],
  });
  setTimeout(() => { const f = tbody.querySelector('input'); f?.focus(); f?.select(); });
  return dlg;
}

// ═════════════════════════════════════ Types… and Edit Type… ═════════════════════════════════════
const KIND_WORD = { wall: 'wall', door: 'door', window: 'window', floor: 'floor', ceiling: 'ceiling' };

/** The value boxes a type of this kind has: [{ key, label, get(t) -> text, apply(text) -> changes }]. */
function typeFields(ws, kind) {
  const L = (v) => (v === undefined || v === null ? '' : ws.fmt.long(v));
  const len = (key, label) => ({ key, label, get: (t) => L(t[key]), apply: (text) => ({ [key]: lenIn(ws, text) }), tip: label });
  const fire = { key: 'fire_rating', label: 'Fire rating', get: (t) => t.fire_rating || '', apply: (text) => ({ fire_rating: text }), tip: 'Such as 1 HR or 45 min; none takes it off' };
  if (kind === 'wall') return [len('thickness_in', 'Thickness'), fire];
  if (kind === 'door') return [len('width_in', 'Width'), len('height_in', 'Height'), fire];
  if (kind === 'window') return [len('width_in', 'Width'), len('height_in', 'Height'), len('sill_in', 'Sill')];
  if (kind === 'floor' || kind === 'ceiling') return [len('thickness_in', 'Thickness')];
  return [];
}
const usedWords = (n, kind) => `${n} ${n === 1 ? KIND_WORD[kind] : `${KIND_WORD[kind]}s`}`;

/** Types…: every type of the building by kind, each changed where it stands (one undo step per change). */
export function typesDialog(ws) {
  if (noBuilding(ws)) return null;
  const host = hostOf(ws);
  if (!host.live) { host.ensure().then(() => typesDialog(ws)); return null; }
  const wrap = h('div', { class: 'ptable-wrap' });
  const adding = {};
  let dlg = null;
  const run = async (q, again = true) => { const ok = await commit(ws, q); if (again) render(); return ok; };
  const render = () => {
    const live = host.live;
    const ctx = ctxOf(ws);
    const rows = typeRows(ctx);
    const table = h('table', { class: 'ptable' }, h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Values'), h('th', null, 'Used by'), h('th', null, ''))));
    const tb = h('tbody');
    table.append(tb);
    for (const [kind, group] of Object.entries(TYPE_GROUPS)) {
      const list = rows.filter((r) => r.kind === kind);
      tb.append(h('tr', { class: 'grp' }, h('td', { colspan: 4 }, `${group} (${list.length})`)));
      const fields = typeFields(ws, kind);
      for (const t of list) {
        const nm = h('input', { class: 'inp', value: t.name, spellcheck: 'false', 'aria-label': `${t.name} name` });
        nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); nm.blur(); } if (e.key === 'Escape') { nm.value = t.name; nm.blur(); } });
        nm.addEventListener('change', async () => {
          const v = nm.value.trim();
          if (!v || v === t.name) { nm.value = t.name; return; }
          let q;
          try { q = typeEditRequest(ctxOf(ws), t.id, { name: v }); } catch (e) { nm.classList.add('bad'); toast(e.message, 'error', 4000); return; }
          if (!(await run(q))) nm.classList.add('bad');
        });
        const vals = h('div', { class: 'tv' }, fields.map((f) => {
          const inp = h('input', { class: 'inp', value: f.get(t), spellcheck: 'false', 'aria-label': `${t.name} ${f.label}`, title: f.tip, placeholder: f.label });
          const was = inp.value;
          inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } if (e.key === 'Escape') { inp.value = was; inp.blur(); } });
          inp.addEventListener('change', async () => {
            if (inp.value.trim() === was) return;
            if (!inp.value.trim() && f.key !== 'fire_rating') { inp.value = was; return; }
            let q;
            try { q = typeEditRequest(ctxOf(ws), t.id, f.apply(inp.value.trim())); } catch (e) { inp.classList.add('bad'); toast(e.message, 'error', 4000); return; }
            if (q.same) { inp.value = was; return; }
            if (!(await run(q))) inp.classList.add('bad');
          });
          return h('label', { class: 'tvf' }, h('span', null, f.label), inp);
        }));
        const del = h('button', { class: 'btn small', title: 'Delete', 'aria-label': `Delete ${t.name}`, onclick: async () => {
          let q;
          try { q = typeDeleteRequest(ctxOf(ws), t.id); } catch (e) { toast(e.message, 'error', 5000); return; }
          run(q);
        } }, iconEl('trash'));
        tb.append(h('tr', null, h('td', null, nm), h('td', null, vals), h('td', { class: 'num' }, String(t.used)), h('td', null, del)));
      }
      // a new type is a duplicate of one (the starter types an opened file lacks are offered too)
      const sources = typeChoices(ctx, kind);
      if (sources.length) {
        const from = h('select', { class: 'inp', 'aria-label': `Duplicate which ${KIND_WORD[kind]} type` }, sources.map((t) => h('option', { value: t.id }, t.name)));
        if (adding[kind]?.from && sources.some((t) => t.id === adding[kind].from)) from.value = adding[kind].from;
        const name = h('input', { class: 'inp', placeholder: 'New type name', spellcheck: 'false', 'aria-label': `New ${KIND_WORD[kind]} type name`, value: adding[kind]?.name || '' });
        name.addEventListener('input', () => { adding[kind] = { from: from.value, name: name.value }; });
        from.addEventListener('change', () => { adding[kind] = { from: from.value, name: name.value }; });
        const add = async () => {
          let q;
          try { q = typeDuplicateRequest(ctxOf(ws), from.value, name.value); } catch (e) { name.classList.add('bad'); toast(e.message, 'error', 4000); return; }
          adding[kind] = null;
          run(q);
        };
        name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); add(); } });
        tb.append(h('tr', { class: 'add' }, h('td', null, name), h('td', null, h('label', { class: 'tvf' }, h('span', null, 'From'), from)), h('td', null), h('td', null, h('button', { class: 'btn small', onclick: add }, iconEl('plus'), ' Add'))));
      }
    }
    void live;
    wrap.replaceChildren(table);
  };
  render();
  const unsub = host.onChange(() => { if (wrap.isConnected && !wrap.contains(document.activeElement)) render(); });
  dlg = modal({
    title: 'TYPES', width: 1040, cls: 'bd-types', onClose: () => unsub(),
    body: h('div', { class: 'tk-dlg' }, wrap, h('div', { class: 'sl-hint' }, 'Each change is one step (Undo brings it back). A type changes every element of it; a new type is a copy of one that you name. A type in use cannot be deleted.')),
    buttons: [{ label: 'Done', primary: true }],
  });
  return dlg;
}

/** The type of what is picked (one type for all of it), or null with the words toasted. */
function pickedType(ws) {
  const live = hostOf(ws).live;
  const ids = split(ws).real;
  if (!ids.length) { toast('Pick a wall, door, window, floor or ceiling to change its type', 'info', 3000); return null; }
  const ctx = ctxOf(ws);
  const types = new Set(ids.map((id) => ctx.head.elements[id]?.typeId || ''));
  if (types.size > 1) { toast('The picked elements have different types: pick elements of one type', 'info', 3500); return null; }
  const typeId = [...types][0];
  const t = typesOf(ctx).find((x) => x.id === typeId && !x.preset);
  if (!t || !TYPE_GROUPS[t.kind]) {
    const k = ctx.view.info[ids[0]]?.kind;
    toast(['wall', 'door', 'window', 'floor', 'ceiling'].includes(k) ? `This ${k} has no type of the building's own yet: choose one in PROPERTIES (Type), then Edit Type… changes it` : 'Pick a wall, door, window, floor or ceiling to change its type', 'info', 4500);
    return null;
  }
  void live;
  return { t, ids };
}

export function editTypeDialog(ws, { typeId = null } = {}) {
  if (noBuilding(ws)) return null;
  const host = hostOf(ws);
  if (!host.live) { host.ensure().then(() => editTypeDialog(ws, { typeId })); return null; }
  let t, ids = [];
  if (typeId) {
    t = typesOf(ctxOf(ws)).find((x) => x.id === typeId);
    if (!t) return null;
  } else {
    const p = pickedType(ws);
    if (!p) return null;
    ({ t, ids } = p);
  }
  const ctx = ctxOf(ws);
  const used = typeRows(ctx).find((r) => r.id === t.id)?.used ?? 0;
  const kind = t.kind;
  const name = h('input', { class: 'inp', value: t.name, spellcheck: 'false', 'aria-label': 'Name' });
  const fields = typeFields(ws, kind).map((f) => ({ f, inp: h('input', { class: 'inp', value: f.get(t), spellcheck: 'false', 'aria-label': f.label, title: f.tip, placeholder: f.key === 'fire_rating' ? '1 HR, 2 HR, none' : '' }) }));
  let dlg = null;
  for (const el of [name, ...fields.map((x) => x.inp)]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); press(dlg); } });
  const changes = () => {
    const c = {};
    if (name.value.trim() !== t.name) c.name = name.value.trim();
    for (const { f, inp } of fields) { const v = inp.value.trim(); if (v !== f.get(t) && (v || f.key === 'fire_rating')) { try { Object.assign(c, f.apply(v)); } catch (e) { inp.classList.add('bad'); throw e; } } }
    return c;
  };
  dlg = modal({
    title: 'EDIT TYPE', width: 420,
    body: h('div', { class: 'tk-dlg' },
      row('Name', name, 'The type\'s name'),
      ...fields.map(({ f, inp }) => row(f.label, inp, f.tip)),
      h('div', { class: 'sl-hint' }, `This changes all ${usedWords(used, kind)} of this type. Duplicate makes a new type from it.`)),
    buttons: [
      { label: 'Change Type', primary: true, action: async () => {
        let q;
        try { q = typeEditRequest(ctxOf(ws), t.id, changes()); } catch (e) { toast(e.message, 'error', 5000); return false; }
        if (q.same) return true;
        return commit(ws, q);
      } },
      { label: 'Duplicate…', action: async (close) => {
        const nm = await promptText('Duplicate type', 'Name', `${t.name} copy`);
        if (nm === null) return false;
        let q;
        try { q = typeDuplicateRequest(ctxOf(ws), t.id, nm, { thenFor: ids }); } catch (e) { toast(e.message, 'error', 5000); return false; }
        const ok = await commit(ws, q);
        return ok ? undefined : false;
      } },
      { label: 'Cancel' },
    ],
  });
  setTimeout(() => { name.focus(); name.select(); });
  return dlg;
}

/** PROPERTIES' New Type…: a copy of the picked elements' type, named, and they are put on it. */
export async function newTypeFor(ws, ids) {
  const host = hostOf(ws);
  const live = host.live;
  if (!live) return false;
  const ctx = ctxOf(ws);
  const first = ctx.head.elements[ids[0]];
  const kind = ctx.view.info[ids[0]]?.kind === 'roof' ? 'floor' : ctx.view.info[ids[0]]?.kind;
  const own = first?.typeId ? ctx.head.elements[first.typeId] : null;
  const t = own?.kind === 'element_type' ? { id: own.id, name: own.name } : typeChoices(ctx, kind)[0];
  if (!t) { toast('There is no type to copy here: pick a wall, door, window, floor or ceiling', 'info', 3000); return false; }
  const nm = await promptText('New type', 'Name', `${t.name} copy`);
  if (nm === null) return false;
  let q;
  try { q = typeDuplicateRequest(ctx, t.id, nm, { thenFor: ids }); } catch (e) { toast(e.message, 'error', 5000); return false; }
  q = { ...q, label: 'New type' };
  return commit(ws, q);
}

// ═════════════════════════════════════ Read Again's confirm ═════════════════════════════════════
/** Read Again when the design has edits: 'keep' | 'file' | 'cancel' (no ask, 'file', when there are none). */
export async function rereadChoice(ws, name) {
  const edits = ws.data?.edits?.length || 0;
  const shapeEdits = Object.keys(ws.data?.shapeEdits || {}).length;
  if (!edits && !shapeEdits) return 'file';
  const n = edits + shapeEdits;
  return ask('Read again', `${name || 'The file'} will be read again. This design has ${plural(n, 'edit')} on top of it.\n\nKeep My Edits lays them on the file as it is now (an edit whose element is not in the file any more is listed in Counts). Start from the File drops them (Undo brings them back).`,
    [{ key: 'keep', label: 'Keep My Edits', primary: true }, { key: 'file', label: 'Start from the File' }, { key: 'cancel', label: 'Cancel' }]);
}
