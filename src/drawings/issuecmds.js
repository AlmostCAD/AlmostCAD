// Issuing a shop drawing's sheets and its revision clouds (0.67.0, the third update of the shop drawing round, part
// two): Issue Set (this revision's line in each issued sheet's DRAWING REVISIONS and its REV, what each sheet shows kept
// for the next issue, what changed since each was last issued clouded, the issued sheets saved as one PDF bookmarked by
// sheet), Cloud Changes (the clouds alone, to look over before issuing), Revision Cloud (one drawn by hand: drag a box)
// and a cloud's own dialog (its revision, its delta). What is compared and the clouds' shapes are revisions.js.
import { tempOn } from './temphide.js';
import { h, modal, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { did } from './model.js';
import { drawingNumbers } from './shoppieces.js';
import { revDate, nextRevision, revisionLine, withRevision, sheetSnapshot, lastIssueOf, sheetChanges, changeWords, cloudOutlines } from './revisions.js';

const ws = (app) => app.drawingWs;
const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
const chk = (cb, label) => h('label', { class: 'chk-row' }, cb, h('span', null, label));
const stop = (e) => { if (e.key !== 'Escape') e.stopPropagation(); };
const validBox = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1];

/** How far a cloud stands off what it clouds, and how near two changes come to share one (paper inches). */
const CLOUD_PAD = 0.12, CLOUD_JOIN = 0.5;

/** What Issue Set's Description offers (typed words are kept as typed). */
export const ISSUE_WORDS = ['ISSUED FOR REVIEW', 'ISSUED FOR APPROVAL', 'ISSUED FOR COORDINATION', 'REVISED PER COMMENTS', 'ISSUED FOR FABRICATION', 'ISSUED FOR CONSTRUCTION', 'AS-BUILT'];

/** A sheet's duct plans with what each shows (its crop; null: the whole job). */
const plansOf = (sheet) => (sheet?.views || []).filter((v) => v.type === 'plan').map((v) => ({ view: v, box: validBox(v.crop) ? v.crop : null }));

/** What every sheet of a drawing shows now: { [sheetId]: snapshot } (revisions.js sheetSnapshot). */
export function snapshotsOf(app, dw) {
  const shop = ws(app).engine.shopOfTakeoff();
  const nos = shop ? drawingNumbers(dw, shop.pieces) : {};
  const out = {};
  for (const s of dw.sheets) out[s.id] = sheetSnapshot(shop?.pieces || [], shop?.parts || [], nos[s.id] || {}, plansOf(s).map((p) => p.box));
  return out;
}

/** Each sheet's changes since it was last issued: { [sheetId]: { last: issue | null, list } }. */
export function changesOf(dw, now) {
  const out = {};
  for (const s of dw.sheets) {
    const last = lastIssueOf(dw, s.id);
    out[s.id] = { last, list: last ? sheetChanges(last.snap[s.id], now[s.id]) : [] };
  }
  return out;
}

/** Each duct plan's labels on a drawing's sheets: { [viewId]: labels } (ductlabels.js, plan inches). */
export async function planLabels(w, dw) {
  const out = {};
  for (const s of dw.sheets) {
    if (!s.views.some((v) => v.type === 'plan')) continue;
    // (0.75.0: not the screen's while something is temporarily hidden there)
    const data = s === w.sheet && w.viewData && !tempOn(w.tempOf()) ? w.viewData : await w.engine.sheet(dw, s);
    for (const v of s.views) if (v.type === 'plan') out[v.id] = data?.get(v.id)?.labels || [];
  }
  return out;
}

/** A label's outline on the plan as a cloud takes it. */
const labelBox = (L) => ({ c: L.c, hw: (L.w || 0) / 2, hh: (L.h || 0) / 2, ang: ((L.ang || 0) * Math.PI) / 180 });

/**
 * The clouds round a sheet's changes: on the duct plan that shows each, round the piece and the labels that name it
 * (labels: planLabels'; a piece taken out has none left), the given revision in each delta.
 */
export function cloudsOf(sheet, list, rev, labels = {}) {
  const plans = plansOf(sheet);
  if (!plans.length || !list?.length) return [];
  const per = new Map();
  const planOf = (b) => plans.find((x) => !x.box || (b.c[0] >= x.box[0] && b.c[0] <= x.box[2] && b.c[1] >= x.box[1] && b.c[1] <= x.box[3])) || plans[0];
  const add = (p, b) => { if (!per.has(p)) per.set(p, []); per.get(p).push(b); };
  for (const c of list) {
    for (const b of c.boxes) add(planOf(b), b);
    if (c.what === 'removed' || !c.boxes.length) continue;
    const p = planOf(c.boxes[c.boxes.length - 1]);
    for (const L of labels[p.view.id] || []) {
      if (c.part ? (L.id === `d:${c.id}` || L.id === `t:${c.id}`) : L.piece === c.id) add(p, labelBox(L));
    }
  }
  const out = [];
  for (const [p, boxes] of per) {
    const sc = p.view.scale > 0 ? p.view.scale : 1 / 48;
    for (const o of cloudOutlines(boxes, { pad: CLOUD_PAD / sc, join: CLOUD_JOIN / sc })) out.push({ id: did('rc'), auto: true, rev: String(rev), view: p.view.id, pts: o.pts, tag: o.tag });
  }
  return out;
}

const revOf = (c) => String(c?.rev ?? '').trim();
/** The revisions a drawing has issued. */
export const issuedRevs = (dw) => new Set((dw.issues || []).map((x) => String(x.rev ?? '').trim()));
/**
 * A sheet's clouds with fresh ones from a comparison: the clouds a comparison drew for a revision not issued yet (Cloud
 * Changes' look ahead) and those of the revision `rev` give way; clouds of issued revisions and those drawn or moved by
 * hand stay.
 */
const withClouds = (sheet, clouds, issued, rev = null) => [...(sheet.clouds || []).filter((c) => !(c.auto && (!issued.has(revOf(c)) || (rev != null && revOf(c) === String(rev))))), ...clouds];

/** A sheet's name in a list: its drawing number and title ("SD-101 DUCTWORK PLAN"), else its tab's name. */
export function sheetName(dw, s) {
  const t = { ...(dw.title || {}), ...(s.title || {}) };
  return [t.dwgNo, t.title].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || s.name || 'Sheet';
}

// ───────────────────────────── Issue Set ─────────────────────────────

/**
 * The data part of Issue Set, done on the drawing d inside an edit: o { rev, date, desc, by, ids, cloud, clearOld }, now / ch
 * (snapshotsOf, changesOf), labels (planLabels, when clouding). -> how many clouds the revision has on the sheets issued
 */
export function applyIssue(d, o, { now, ch, labels = {} }) {
  const line = revisionLine(o);
  const rev = String(o.rev);
  let clouds = 0;
  const issued = issuedRevs(d);
  for (const s of d.sheets) {
    if (!o.ids.includes(s.id)) continue;
    s.title = { ...(s.title || {}), rev, revisions: withRevision(s.title?.revisions || '', line) };
    if (o.cloud) {
      const c = ch[s.id];
      s.clouds = withClouds(s, c?.last ? cloudsOf(s, c.list, rev, labels) : [], issued, rev);
    }
    // the clouds of earlier revisions come off (this revision's, drawn or by hand, stay)
    if (o.clearOld) s.clouds = (s.clouds || []).filter((c) => !issued.has(revOf(c)) || revOf(c) === rev);
    // what Cloud Changes drew ahead for a revision now issued under another number takes this one
    for (const c of s.clouds || []) if (c.auto && !issued.has(revOf(c))) c.rev = rev;
    clouds += (s.clouds || []).filter((c) => revOf(c) === rev).length;
    if (s.clouds && !s.clouds.length) delete s.clouds;
  }
  const snap = {};
  for (const id of o.ids) snap[id] = now[id];
  d.issues = [...(d.issues || []), { rev: String(o.rev), date: o.date, desc: o.desc, by: o.by, sheets: o.ids.slice(), snap }];
  return clouds;
}

/**
 * What Issue Set would do now, without doing it: { first, rev (the next), sheets: [{ id, name, last (revision last issued, or
 * null), changes (count), words, issue (the dialog checks it) }], looked (clouds for a revision not issued yet are on the
 * sheets), hasOld (clouds of issued revisions are on them), anyChanged }.
 */
export function issuePreview(dw, now, ch) {
  const first = !(dw.issues || []).length;
  const issued = issuedRevs(dw);
  const sheets = dw.sheets.map((s) => {
    const c = ch[s.id];
    return { id: s.id, name: sheetName(dw, s), last: c.last ? String(c.last.rev) : null, changes: c.list.length, words: changeWords(c.list), issue: first || !c.last || c.list.length > 0 };
  });
  return {
    first, rev: nextRevision(dw), sheets, anyChanged: Object.values(ch).some((c) => c.last && c.list.length),
    looked: dw.sheets.some((s) => (s.clouds || []).some((c) => !issued.has(revOf(c)))), hasOld: dw.sheets.some((s) => (s.clouds || []).some((c) => issued.has(revOf(c)))),
  };
}

/** The data part of Cloud Changes, done on the drawing d inside an edit: -> { clouds, sheets } drawn. */
export function applyCloudChanges(d, { ch, rev, labels }) {
  const issued = issuedRevs(d);
  let clouds = 0, sheets = 0;
  for (const s of d.sheets) {
    const c = ch[s.id];
    if (!c?.last) continue;
    const list = cloudsOf(s, c.list, rev, labels);
    if (list.length) { clouds += list.length; sheets++; }
    s.clouds = withClouds(s, list, issued);
    if (!s.clouds.length) delete s.clouds;
  }
  return { clouds, sheets };
}

/**
 * A hand-drawn Revision Cloud round a paper box [x0, y0, x1, y1] (y down): on the duct plan holding the box's middle it is
 * kept in the plan's inches (plans: [{ view, X, bbox }]). -> the cloud, or null for a box under 0.15 in either way
 */
export function cloudRecord(box, plans, rev) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) || Math.abs(box[2] - box[0]) < 0.15 || Math.abs(box[3] - box[1]) < 0.15) return null;
  const x0 = Math.min(box[0], box[2]), x1 = Math.max(box[0], box[2]), y0 = Math.min(box[1], box[3]), y1 = Math.max(box[1], box[3]);
  const paper = [[x0, y1], [x1, y1], [x1, y0], [x0, y0]];
  const mid = [(x0 + x1) / 2, (y0 + y1) / 2];
  let view = null, X = null;
  for (const pl of plans || []) {
    if (!pl.X || !validBox(pl.bbox)) continue;
    const p = pl.X.U(mid);
    if (p[0] >= pl.bbox[0] && p[0] <= pl.bbox[2] && p[1] >= pl.bbox[1] && p[1] <= pl.bbox[3]) { view = pl.view; X = pl.X; break; }
  }
  const r2 = (p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];
  const c = { id: did('rc'), rev, pts: paper.map((p) => r2(X ? X.U(p) : p)), tag: r2(X ? X.U([x1, y0]) : [x1, y0]) };
  if (view) c.view = view.id;
  return c;
}

/** Issue Set: the dialog, then the revision on the sheets checked, the clouds, what they show kept and the PDF. */
export async function issueSetCmd(app) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return;
  const now = snapshotsOf(app, dw);
  const ch = changesOf(dw, now);
  const first = !(dw.issues || []).length;
  const last = app.prefs.issueSet || {};
  const inp = (v, label, ph = '') => { const el = h('input', { class: 'inp', value: v ?? '', placeholder: ph, spellcheck: 'false', 'aria-label': label }); el.addEventListener('keydown', stop); return el; };
  const f = {
    rev: inp(nextRevision(dw), 'Revision'),
    date: inp(revDate(), 'Date', 'MM/DD/YY'),
    desc: inp(first ? 'ISSUED FOR REVIEW' : 'REVISED PER COMMENTS', 'Description'),
    by: inp(last.by || dw.title?.drawn || '', 'By', 'Your initials'),
  };
  f.desc.setAttribute('list', 'is-words');
  const words = h('datalist', { id: 'is-words' }, ISSUE_WORDS.map((x) => h('option', { value: x })));
  // the sheets: each with what changed since it was last issued; a sheet that changed (or was never issued) is checked
  const boxes = new Map();
  const rows = dw.sheets.map((s, i) => {
    const c = ch[s.id];
    const cb = h('input', { type: 'checkbox', 'aria-label': `Issue ${sheetName(dw, s)}` });
    cb.checked = first || !c.last || c.list.length > 0;
    boxes.set(s.id, cb);
    const what = !c.last ? (first ? 'First issue' : 'Not issued before') : c.list.length ? `${changeWords(c.list)} since revision ${c.last.rev}` : `No change since revision ${c.last.rev}`;
    return h('tr', null, h('td', null, cb), h('td', { class: 'num' }, String(i + 1)), h('td', null, sheetName(dw, s)), h('td', { class: 'is-what' }, what));
  });
  const table = h('table', { class: 'ptable' }, h('tr', null, ...['', '', 'Sheet', 'Since it was last issued'].map((x) => h('th', null, x))), ...rows);
  const all = h('button', { class: 'btn small' }, 'All');
  const none = h('button', { class: 'btn small' }, 'None');
  all.addEventListener('click', () => { for (const cb of boxes.values()) cb.checked = true; });
  none.addEventListener('click', () => { for (const cb of boxes.values()) cb.checked = false; });
  const anyChanged = Object.values(ch).some((c) => c.last && c.list.length);
  // clouds for a revision not issued yet (Cloud Changes' or drawn by hand) were looked over: kept as they are unless
  // asked again
  const issued = issuedRevs(dw);
  const looked = dw.sheets.some((s) => (s.clouds || []).some((c) => !issued.has(revOf(c))));
  const cloud = h('input', { type: 'checkbox' });
  cloud.checked = anyChanged && !looked && last.cloud !== false;
  const old = h('input', { type: 'checkbox' });
  old.checked = last.clearOld !== false;
  const hasOld = dw.sheets.some((s) => (s.clouds || []).some((c) => issued.has(revOf(c))));
  const pdf = h('input', { type: 'checkbox' });
  pdf.checked = last.pdf !== false;
  const body = h('div', { class: 'is-dlg' },
    row('Revision', f.rev), row('Date', f.date), row('Description', f.desc), words, row('By', f.by),
    h('div', { class: 'ptable-wrap' }, table),
    h('div', { class: 'dw-inline' }, all, none),
    first ? null : chk(cloud, looked ? 'Cloud what changed again (the clouds Cloud Changes drew are drawn again)' : anyChanged ? 'Cloud what changed on the sheets issued, with this revision in each delta' : 'Cloud what changed on the sheets issued (nothing has changed)'),
    hasOld ? chk(old, 'Take the clouds of earlier revisions off the sheets issued') : null,
    chk(pdf, 'Save the sheets issued as one PDF, bookmarked by sheet'),
    h('div', { class: 'dw-tip' }, 'Each sheet issued gets this revision in its strip (DRAWING REVISIONS and REV). AlmostCAD keeps what each one shows now, so the next issue can cloud what changed since. A sheet left unchecked keeps its last revision.'));
  return new Promise((resolve) => {
    modal({
      title: 'ISSUE SET', key: 'modal:ISSUE SET', body, width: 720,
      buttons: [
        { label: 'Issue', primary: true, action: async (close) => {
          const rev = f.rev.value.trim();
          const ids = dw.sheets.filter((s) => boxes.get(s.id).checked).map((s) => s.id);
          if (!rev) { toast('Type the revision (1, 2, A...)', 'info', 3000); f.rev.focus(); return false; }
          if (!ids.length) { toast('Check the sheets to issue', 'info', 3000); return false; }
          const o = { rev, date: f.date.value.trim(), desc: f.desc.value.trim(), by: f.by.value.trim(), ids, cloud: !first && cloud.checked, clearOld: hasOld && old.checked, pdf: pdf.checked };
          // (the cloud choice is remembered only when it was offered with something to cloud)
          app.prefs.issueSet = { by: o.by.toUpperCase(), cloud: !first && !looked && anyChanged ? cloud.checked : last.cloud !== false, clearOld: hasOld ? old.checked : last.clearOld !== false, pdf: o.pdf };
          app.savePrefs?.();
          close();
          try { await issueSet(app, o, { now, ch }); } catch (e) { console.error(e); toast(`Issue Set: ${e.message || e}`, 'error', 6000); }
          resolve();
          return false;
        } },
        { label: 'Cancel', action: () => resolve() },
      ],
      onClose: () => resolve(),
    });
  });
}

/**
 * Issue the sheets o.ids at revision o.rev (one undo step): its line in each one's revisions and its REV, the clouds
 * round what changed (o.cloud), what each shows kept in the drawing's issues; then the PDF of them (o.pdf).
 * -> { sheets, clouds, path }
 */
export async function issueSet(app, o, { now = null, ch = null } = {}) {
  const w = ws(app);
  const dw = w.drawing;
  now = now || snapshotsOf(app, dw);
  ch = ch || changesOf(dw, now);
  const labels = o.cloud ? await planLabels(w, dw) : {};
  let clouds = 0;
  await w.edit('Issue Set', (d) => { clouds = applyIssue(d, o, { now, ch, labels }); }, { recompute: false });
  const n = o.ids.length;
  const said = `Revision ${o.rev} issued on ${n === 1 ? 'one sheet' : `${n} sheets`}${clouds ? `, ${clouds === 1 ? 'one cloud' : `${clouds} clouds`} round what changed` : ''}`;
  let path = null;
  if (o.pdf) {
    toast('Preparing the PDF…', 'info', 1500);
    const idx = dw.sheets.map((s, i) => (o.ids.includes(s.id) ? i : -1)).filter((i) => i >= 0);
    const { drawingPrintJob } = await import('./commands.js');
    const job = await drawingPrintJob(app, { sheets: idx });
    job.defaultName = `${dw.name} - REV ${String(o.rev).replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
    try { path = await host.printPdf(job); } catch (e) { toast(`${said}. The PDF failed: ${e.message || e}`, 'error', 7000); return { sheets: n, clouds, path: null }; }
  }
  toast(path ? `${said}. PDF saved: ${path}` : `${said}.`, 'ok', 6000);
  return { sheets: n, clouds, path };
}

// ───────────────────────────── Cloud Changes ─────────────────────────────

/** Cloud Changes: clouds round what changed on every sheet since it was last issued, the next revision in each delta. */
export async function cloudChangesCmd(app) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return;
  if (!dw.sheets.some((s) => lastIssueOf(dw, s.id))) { toast('Nothing has been issued yet: Issue Set keeps what each sheet shows, then Cloud Changes clouds what changed since', 'info', 6000); return; }
  const now = snapshotsOf(app, dw);
  const ch = changesOf(dw, now);
  const rev = nextRevision(dw);
  const labels = await planLabels(w, dw);
  let clouds = 0, sheets = 0;
  await w.edit('Cloud Changes', (d) => { ({ clouds, sheets } = applyCloudChanges(d, { ch, rev, labels })); }, { recompute: false });
  if (clouds) toast(`${clouds === 1 ? 'One cloud' : `${clouds} clouds`} on ${sheets === 1 ? 'one sheet' : `${sheets} sheets`} round what changed since each was last issued (revision ${rev} in the deltas)`, 'ok', 6000);
  else toast('Nothing has changed since the last issue', 'info', 4000);
  return { clouds, sheets, rev };
}

// ───────────────────────────── Revision Cloud ─────────────────────────────

/** Revision Cloud: drag a box round something; on a duct plan the cloud moves with it. */
export function revCloudTool(app) {
  const w = ws(app);
  let q0 = null, q1 = null;
  w.startTool({
    id: 'dw.revCloud', hint: 'Drag a box round what changed (Esc: done)',
    down: (q) => { q0 = q; q1 = q; },
    move: (q) => { if (q0) { q1 = q; w.renderOverlay(); } },
    up: async (q) => {
      if (!q0) return;
      const a = q0, b = q;
      q0 = null; q1 = null;
      if (Math.abs(a[0] - b[0]) < 0.15 || Math.abs(a[1] - b[1]) < 0.15) { toast('Drag a box round what changed', 'info', 2500); w.renderOverlay(); return; }
      const plans = w.sheet.views.filter((v) => v.type === 'plan').map((v) => ({ view: v, X: w.xfs.get(v.id), bbox: w.viewData?.get(v.id)?.bbox }));
      const c = cloudRecord([a[0], a[1], b[0], b[1]], plans, nextRevision(w.drawing));
      await w.edit('Revision Cloud', (d, s) => { s.clouds = [...(s.clouds || []), c]; }, { recompute: false });
      w.renderOverlay();
    },
    overlay: () => {
      if (!q0 || !q1) return '';
      const x = Math.min(q0[0], q1[0]), y = Math.min(q0[1], q1[1]);
      return `<rect x="${x}" y="${y}" width="${Math.abs(q1[0] - q0[0])}" height="${Math.abs(q1[1] - q0[1])}" fill="rgba(47,143,216,.06)" stroke="#2f8fd8" stroke-width="0.016" stroke-dasharray="0.1 0.06"/>`;
    },
    cancel: () => { q0 = null; q1 = null; },
  });
}

/** A cloud's dialog: its revision and whether its delta shows. */
export async function editCloud(app, it) {
  const w = ws(app);
  const c = it.obj;
  const rev = h('input', { class: 'inp', value: c.rev ?? '', spellcheck: 'false', 'aria-label': 'Revision' });
  rev.addEventListener('keydown', stop);
  const delta = h('input', { type: 'checkbox' });
  delta.checked = c.delta !== false;
  let out = null;
  await new Promise((resolve) => modal({
    title: 'REVISION CLOUD', width: 400,
    body: h('div', null, row('Revision', rev), chk(delta, 'Show the delta with the revision'),
      h('div', { class: 'dw-tip' }, c.auto ? 'Cloud Changes drew this cloud round what changed since the sheet was last issued; it draws its clouds again each time. Drag it to move it, Delete takes it off.' : 'Drag it to move it, Delete takes it off.')),
    buttons: [{ label: 'OK', primary: true, action: () => { out = { rev: rev.value.trim(), delta: delta.checked }; } }, { label: 'Cancel' }],
    onClose: resolve,
  }));
  if (!out) return;
  await w.edit('Edit revision cloud', () => {
    c.rev = out.rev;
    if (out.delta) delete c.delta; else c.delta = false;
    // a cloud a person changed is theirs: Cloud Changes leaves it be
    delete c.auto;
  }, { recompute: false });
}
