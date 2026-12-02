// CHECK > COORDINATE > Mark Rated Wall… and Rated Walls… (0.104.0): the walls the rated-wall check (ratedwalls.js) looks at.
// Mark Rated Wall… takes two clicks on the sheet and a small dialog (rating, kind, thickness); Rated Walls… is the window that
// lists every rated wall - the ones the models say (their FireRating) and the ones marked by hand - with the ducts that go
// through each without its damper; Edit Wall… and Delete Wall change the marks (one undo step each).
import { h, toast, modal, showMenu } from '../ui/dom.js';
import { addRatedWall, editRatedWall, deleteRatedWall, setRatedWallShown } from './edit.js';
import { ratedWalls, ratingWords, parseRating } from './ratedwalls.js';

const numText = (v) => (Number.isFinite(v) ? String(v) : '');
const numOf = (t) => { const x = String(t).trim(); if (x === '') return null; const v = Number(x.replace(/,/g, '')); return Number.isFinite(v) ? v : NaN; };
const KINDS = [['fire', 'Fire wall (needs a fire damper)'], ['smoke', 'Smoke barrier (needs a smoke damper)'], ['both', 'Fire and smoke (needs a combination fire / smoke damper)']];
const NEEDS = { fire: 'Fire damper', smoke: 'Smoke damper', both: 'Combination fire / smoke damper' };

/**
 * MARK RATED WALL / EDIT RATED WALL: `mark` the wall to change, else `ends` ({ a, b }: the two clicks) for a new one.
 * after() runs once the takeoff has changed.
 */
export function wallDialog(ws, mark, ends, after) {
  const fRating = h('input', { class: 'inp', value: mark?.rating || '', placeholder: 'for example 1 HR or 90 min', spellcheck: 'false', 'aria-label': 'Rating' });
  const fKind = h('select', { class: 'inp', 'aria-label': 'Kind' }, ...KINDS.map(([v, l]) => h('option', { value: v }, l)));
  fKind.value = mark?.kind || 'fire';
  const fT = h('input', { class: 'inp', value: numText(mark?.t), placeholder: `${ws.std?.ratedWall?.thicknessIn ?? 6} (standard)`, spellcheck: 'false', 'aria-label': 'Thickness (in)' });
  const fZ0 = h('input', { class: 'inp', value: numText(mark?.z0), placeholder: '0 (the floor)', spellcheck: 'false', 'aria-label': 'Bottom (in)' });
  const fZ1 = h('input', { class: 'inp', value: numText(mark?.z1), placeholder: 'the structure', spellcheck: 'false', 'aria-label': 'Top (in)' });
  const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
  return modal({
    title: mark ? 'EDIT RATED WALL' : 'MARK RATED WALL', width: 460,
    body: h('div', { class: 'tk-dlg' },
      row('Rating', fRating, 'The wall\'s fire rating as the drawings give it: 1 HR, 1-1/2 HR, 90 min. Blank: rated, rating not given (a warning, not an error)'),
      row('Kind', fKind, 'Which damper the wall needs where a duct goes through it'),
      row('Thickness (in)', fT, 'How thick the wall is, inches. Blank takes the standard (Preferences > Takeoff Standards > Rated walls)'),
      row('Bottom (in)', fZ0, 'Where the wall starts above the floor, inches. Blank is the floor'),
      row('Top (in)', fZ1, 'Where the wall ends, inches above the floor. Blank is the structure'),
      h('div', { class: 'sl-hint' }, 'A duct line that goes through the wall without a damper of this kind is a problem in CHECKS (Rated walls).')),
    buttons: [
      { label: 'OK', primary: true, action: () => {
        const vals = { t: numOf(fT.value), z0: numOf(fZ0.value), z1: numOf(fZ1.value) };
        for (const [f, k, w] of [[fT, 't', 'Thickness'], [fZ0, 'z0', 'Bottom'], [fZ1, 'z1', 'Top']]) {
          if (Number.isNaN(vals[k])) { f.classList.add('bad'); toast(`${w}: a number in inches, or blank`, 'error'); return false; }
          f.classList.remove('bad');
        }
        const patch = { rating: fRating.value, kind: fKind.value, t: vals.t, z0: vals.z0, z1: vals.z1 };
        // (pre-checked on a copy: a refused value keeps the window, and the reason is said)
        const trial = { ratedWalls: (ws.job.ratedWalls || []).map((w) => ({ ...w })) };
        const pre = mark ? editRatedWall(trial, mark.id, patch) : addRatedWall(trial, { ...ends, ...patch });
        if (!pre.ok) { fRating.classList.add('bad'); toast(pre.why, 'error'); return false; }
        fRating.classList.remove('bad');
        const r = ws.mod.apply(mark ? `Rated wall ${mark.id}` : 'Mark rated wall', (j) => (mark ? editRatedWall(j, mark.id, patch) : addRatedWall(j, { ...ends, ...patch })));
        if (!r) return ws.mod.lastNoop ? true : false;
        after?.();
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
}

/** CHECK > COORDINATE > Rated Walls…: every rated wall, and the ducts through each without its damper. */
export function openRatedWalls(ws) {
  if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
  const wrap = h('div', { class: 'ptable-wrap', style: { width: 'auto' } });
  const hint = h('div', { class: 'sl-hint' });
  let walls = [], picked = 0;
  const find = () => ratedWalls(ws.job, ws.checked, { standards: ws.std || {}, linked: ws.models.forChecks(), cache: ws.models.cache });
  const show = () => {
    const res = find();
    walls = res.walls;
    const open = new Map();
    for (const c of res.crossings) open.set(c.wall.key, (open.get(c.wall.key) || 0) + 1);
    const head = h('tr', null, ...['Wall', 'Where', 'Rating', 'Needs', 'Through it with no damper'].map((t) => h('th', null, t)));
    const rows = walls.map((w, i) => {
      const n = open.get(w.key) || 0;
      const tr = h('tr', { class: i === picked ? 'pk sel' : 'pk' },
        h('td', null, w.id), h('td', null, w.where), h('td', null, ratingWords(w.rating)),
        h('td', null, NEEDS[w.rating.kind] || 'Fire damper'), h('td', null, n ? `${n} duct${n === 1 ? '' : 's'}` : 'none'));
      tr.addEventListener('click', () => { picked = i; show(); });
      return tr;
    });
    wrap.replaceChildren(h('table', { class: 'ptable' }, head, ...(rows.length ? rows : [h('tr', null, h('td', { colspan: 5 }, 'No rated wall yet: Mark Rated Wall… draws one, or load a model whose walls have a FireRating'))])));
    hint.textContent = res.notes.map((n) => n.text).join('. ');
    hint.style.display = res.notes.length ? '' : 'none';
  };
  show();
  const hand = () => { const w = walls[picked]; if (!w) { toast('No wall picked', 'info'); return null; } if (w.source !== 'hand') { toast('This wall is in a model: its rating is the model\'s FireRating. Change it there, or mark the wall by hand', 'info', 3500); return null; } return w.mark; };
  return modal({
    title: 'RATED WALLS', width: 760,
    body: h('div', { class: 'tk-dlg' }, wrap, hint,
      h('div', { class: 'sl-hint' }, 'A duct that goes through one of these walls needs a damper of the kind in Needs, in its line at the wall. The distance a damper may sit from the wall is set in Preferences > Takeoff Standards > Rated walls.')),
    buttons: [
      { label: 'Edit Wall…', action: () => { const m = hand(); if (m) wallDialog(ws, m, null, show); return false; } },
      { label: 'Delete Wall', action: () => { const m = hand(); if (m && ws.mod.apply(`Delete rated wall ${m.id}`, (j) => deleteRatedWall(j, m.id))) { picked = 0; show(); } return false; } },
      { label: 'Close', primary: true },
    ],
  });
}

/** The browser's Rated Walls folder: a row for each wall marked by hand ("W1 · 2 HR · fire"); a model's wall stays under its model. */
export function ratedRows(ws, B, depth = 1) {
  const list = ws.job?.ratedWalls || [];
  B.open.tkRated ??= true;
  const folderMenu = (e) => showMenu([
    { label: 'Mark Rated Wall…', icon: 'tk-wall', action: () => ws.app.runCommand('takeoff.markWall') },
    { label: 'Rated Walls…', icon: 'tk-wall-list', action: () => ws.app.runCommand('takeoff.ratedWalls') },
  ], { x: e.clientX, y: e.clientY });
  B.row({ depth, key: 'tkRated', label: 'Rated Walls', icon: 'folder', badge: list.length ? String(list.length) : undefined, onMenu: folderMenu });
  if (!B.open.tkRated) return;
  if (!list.length) { B.row({ depth: depth + 1, label: 'No rated walls marked', icon: 'tk-wall', onMenu: folderMenu }); return; }
  const KIND = { fire: 'fire', smoke: 'smoke', both: 'fire and smoke' };
  const setShown = (w, v) => ws.mod.apply(`${v ? 'Show' : 'Hide'} rated wall ${w.id}`, (j) => setRatedWallShown(j, w.id, v));
  for (const w of list) {
    const p = parseRating(w.rating, '');
    const r = B.row({
      depth: depth + 1, key: `tkRated:${w.id}`, label: `${w.id} · ${p ? ratingWords({ minutes: p.minutes }) : 'rating not given'} · ${KIND[w.kind] || 'fire'}`, icon: 'tk-wall',
      vis: w.shown !== false, onVis: (v) => setShown(w, v),
      onDbl: () => wallDialog(ws, w, null, () => {}),
      onMenu: (e) => showMenu([
        { label: w.shown !== false ? 'Hide' : 'Show', icon: w.shown !== false ? 'eye-off' : 'eye', action: () => setShown(w, w.shown === false) },
        { label: 'Edit…', icon: 'gear', action: () => wallDialog(ws, w, null, () => {}) },
        { sep: true },
        { label: 'Delete', icon: 'delete', action: () => ws.mod.apply(`Delete rated wall ${w.id}`, (j) => deleteRatedWall(j, w.id)) },
      ], { x: e.clientX, y: e.clientY }),
    });
    r.title = `${w.id}: ${w.rating || 'rating not given'}, ${KIND[w.kind] || 'fire'}`;
  }
}
