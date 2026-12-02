// (0.118.0 c118v) The drawing_layout tool: a part drawing's sheet laid out through AI control, stored the way the DRAWING
// commands store it - the views (list, add a base / projected / section / detail view, move, scale, label, the SCALE line,
// the label's place, the bodies a view leaves out, delete), the balloons, the title block (with the logo) and free notes.
// Every write is one undo step; a refused call changes nothing and says the fix.
import { AutomationError } from './paths.js';
import { findBodies, bodyPath } from './refs.js';
import {
  did, ORIENTS, PROJ_SIDES, formatScale, fitScale, snapScale, scaleOf, viewCenter, alignAxis, dependents, nextLetter,
  projectedTitle, titleFields, sheetHeading, sheetScaleText, scaleList, headingOf, styleOf,
} from '../drawings/model.js';
import { drawingArea, titleBlockRect } from '../drawings/render.js';
import { auxSlide } from '../drawings/viewmods.js';
import { viewAllBodies } from '../drawings/views.js';
import { hiddenOf, followsParent, setHidden, showAllIn, isHidden } from '../drawings/viewhide.js'; // B3's per-view hidden bodies
import { partsList } from '../drawings/partslist.js';
import { hasField, customFields } from '../drawings/titleblock.js';
import { deletionOf, applyDeletion, personFieldsRefusal } from '../drawings/sheetops.js';
import { autoBalloonsFor, paperRoom } from '../drawings/commands.js';
import { scaleFromWords, bodiesFrom, freeSpot, inTheWay, overlapping, toView, planeCutLine, PAPER_WAYS, towardOf, boxesMeet, balloonSpot, uncross } from '../drawings/layoutops.js';
import { host } from '../io/host.js';

const fail = (msg) => { throw new AutomationError(msg); };
const lc = (s) => String(s ?? '').trim().toLowerCase();
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const R2 = (p) => (Array.isArray(p) ? p.map(r4) : p);
const P3 = (v, what) => { if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) fail(`${what}: a model point [x, y, z] in inches`); return v; };
const P2 = (v, what) => { if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) fail(`${what}: [x, y] paper inches from the sheet's top-left corner, y down`); return v; };
const MODEL = (v) => v.type === 'base' || v.type === 'projected' || v.type === 'section' || v.type === 'aux';
/** Views whose scale is their own (the others follow their parent's; an auxiliary or section view may have one of its own). */
const OWN_SCALE = new Set(['base', 'detail', 'flat', 'blank', 'aux', 'section']);
/** A view whose own scale is optional: without one it follows its parent's. */
const MAY_FOLLOW = (v) => v.type === 'aux' || v.type === 'section';
const NOTE_SIZES = [0.1, 0.125, 0.18, 0.25, 0.5];
const LETTERS = /^[A-HJ-NPR-WY]{1,2}$/; // as nextLetter: no I, O, Q, S, X, Z
// (0.118.1 B9) the fields the AI writes; approved, checked, rev, notes, revisions and the rest of the title strip's
// person fields are refused (one rule with drawing_sheet set_title: personFieldsRefusal)
const TB_KEYS = { project: 'project', title: 'title', drawn: 'drawn', date: 'date', code: 'code', job_number: 'code', dwg_no: 'dwgNo', weight: 'weight' };
export const LAYOUT_ACTIONS = ['list', 'add_view', 'edit_view', 'delete_view', 'balloon', 'title_block', 'note'];

/** A scale given as 0.25, "1:4", "1/4" or 3/4" = 1'-0": paper inches per model inch (refused in words otherwise). */
export function scaleValue(v, what = 'scale') {
  const s = scaleFromWords(v);
  if (!s) fail(`${what}: a scale such as "1:4", "2:1", "1/4" or 3/4" = 1'-0" (or paper inches per model inch: 0.25 is 1:4)`);
  return s;
}

export async function drawingLayout(api, p = {}) {
  const app = api.app;
  const action = p.action || 'list';
  if (!LAYOUT_ACTIONS.includes(action)) fail(`action: ${LAYOUT_ACTIONS.join(', ')}`);
  await api.prepare({ design: false });
  const w = app.drawingWs;
  const list = app.doc.data.drawings || [];
  if (!w || !list.length) fail('The design has no drawings (create_drawing makes one)');
  let dw = w.drawing || list[0], si = null;
  if (p.drawing) {
    dw = list.find((d) => d.id === p.drawing || lc(d.name) === lc(p.drawing)) || null;
    if (!dw) for (const d of list) { const i = d.sheets.findIndex((s) => s.id === p.drawing || lc(s.name) === lc(p.drawing)); if (i >= 0) { dw = d; si = i; break; } }
    if (!dw) fail(`No drawing or sheet named "${p.drawing}" (drawings: ${list.map((d) => d.name).join(', ')})`);
  }
  if (p.sheet !== undefined && p.sheet !== null && p.sheet !== '') {
    const n = Number.isInteger(p.sheet) ? p.sheet : dw.sheets.findIndex((s) => s.id === p.sheet || lc(s.name) === lc(p.sheet)) + 1;
    if (!(n >= 1 && n <= dw.sheets.length)) fail(`sheet: its number 1 to ${dw.sheets.length} or its name (${dw.sheets.map((s) => s.name).join(', ')})`);
    si = n - 1;
  }
  if (si === null) si = w.drawingId === dw.id ? w.sheetIdx : 0;
  if (app.workspace !== 'drawing' || w.drawingId !== dw.id || w.sheetIdx !== si) await w.open(dw.id, si);
  await w.refresh();
  const sh = () => w.sheet;
  const form = dw.style?.scaleForm || 'ratio';
  const scaleText = (s) => formatScale(s, form);

  // ------------------------------------------------------------------ finding things
  const viewOf = (key, { model = false, what = 'view' } = {}) => {
    const S = sh();
    if (key === undefined || key === null || key === '') {
      const vs = S.views.filter(model ? MODEL : () => true);
      if (vs.length === 1) return vs[0];
      fail(`${what}: which view (${S.views.map((x) => x.label || x.type).join(', ') || 'the sheet has none'})`);
    }
    const k = lc(key);
    const v = S.views.find((x) => x.id === key) || S.views.find((x) => lc(x.label || '') === k) || S.views.find((x) => lc(x.label || '').startsWith(k)) || (Number.isInteger(key) ? S.views[key - 1] : null);
    if (!v) fail(`${what}: "${key}" is not a view of this sheet (${S.views.map((x) => x.label || x.type).join(', ') || 'it has none'})`);
    if (model && !MODEL(v)) fail(`${what}: ${v.label} is not a view of the model (a base, projected, section or auxiliary view)`);
    return v;
  };
  const geo = (v) => {
    const d = w.viewData.get(v.id), X = w.xfs.get(v.id);
    if (!d?.frame || !X) fail(`${v.label || 'That view'} has no model geometry yet${d?.error ? ` (${d.error})` : ''}`);
    return { d, X, toV: (q) => toView(d.frame, q) };
  };
  const nameOf = (id) => app.doc.bodyState(id)?.name || id;
  const bodyIds = (list2, what) => [...new Set([].concat(list2 ?? []).flatMap((b, k) => { try { return findBodies(app, b); } catch (e) { return fail(`${what}[${k}]: ${e.message}`); } }))];
  // (0.118.1 B9) a body as the person can tell it apart: "<component>/<body>" where its component holds it
  const pathOf = (id) => bodyPath(app, id);
  /**
   * The ids a list of bodies takes in a view that shows `shows`: a name several bodies share (linked or pattern copies)
   * is the ones the view shows; one the view does not show at all is refused by its path, with the view's bodies' paths.
   */
  const bodyIdsIn = (list2, what, shows, label, verb = 'is not in') => [...new Set([].concat(list2 ?? []).flatMap((b, k) => {
    let ids;
    try { ids = findBodies(app, b); } catch (e) { return fail(`${what}[${k}]: ${e.message}`); }
    const here = ids.filter((id) => shows.includes(id));
    // the answer's name_matched says "all N were used": only the ones in the view were
    if (here.length < ids.length && app.automation?.matched) app.automation.matched = app.automation.matched.filter((m) => m.name !== String(b));
    if (!here.length) fail(`${what}: ${ids.length === 1 ? pathOf(ids[0]) : `"${b}" (${ids.map(pathOf).join(', ')})`} ${verb} ${label} (it shows ${shows.map(pathOf).join(', ') || 'no bodies'})`);
    return here;
  }))];

  // ------------------------------------------------------------------ the paper
  const paperW = dw.w || 17, paperH = dw.h || 11;
  const INSET = 0.375;
  const bounds = () => {
    const a = drawingArea({ w: paperW, h: paperH, heading: sheetHeading(dw, sh()), titleBlock: dw.titleBlock });
    return [a.x, a.y, paperW - INSET, paperH - INSET];
  };
  const tbBox = () => { const t = titleBlockRect({ w: paperW, h: paperH, titleBlock: dw.titleBlock }); return [t.x, t.y, t.x + t.w, t.y + t.h]; };
  /** What stands on the paper: [{ id, kind, label, box }] from the sheet as drawn (views with their captions, tables, notes ...). */
  const standing = () => {
    const out = [];
    for (const g of w.paperEl?.querySelectorAll?.('g[data-kind][data-id]') || []) {
      if (g.parentElement?.closest?.('g[data-id]')) continue;
      const kind = g.getAttribute('data-kind');
      if (kind === 'plabel') continue;
      const id = g.getAttribute('data-id');
      const it = w.item(id.split(':')[0]);
      let bb;
      if (kind === 'view' && it?.obj && id === it.obj.id) {
        // a view: its lines' box (a clip or crop does not count in an SVG box) and its caption's words
        const r = w.viewRect(it.obj);
        const box = [...r];
        for (const t of g.querySelectorAll(':scope > text')) { try { const b = t.getBBox(); box[0] = Math.min(box[0], b.x); box[1] = Math.min(box[1], b.y); box[2] = Math.max(box[2], b.x + b.width); box[3] = Math.max(box[3], b.y + b.height); } catch { /* not drawn */ } }
        bb = { x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] };
      } else { try { bb = g.getBBox(); } catch { continue; } }
      if (!(bb.width > 0 || bb.height > 0)) continue;
      const label = kind === 'view' ? (it?.obj?.label || it?.obj?.type || 'a view') : kind === 'table' ? (it?.obj?.title || 'a table') : `a ${kind === 'dim' ? 'dimension' : kind}`;
      out.push({ id, owner: id.split(':')[0], kind, label, box: [bb.x, bb.y, bb.x + bb.width, bb.y + bb.height] });
    }
    out.push({ id: 'titleblock', owner: 'titleblock', kind: 'titleblock', label: 'the title block', box: tbBox() });
    return out;
  };
  /** What a view takes on the paper: its lines' box (a detail its circle) and, under it, room for its caption. */
  const viewBox = (v) => w.viewRect(v);
  /** The view's lines' box about its place at scale s, before it is on the sheet: [x0, y0, x1, y1] relative to at. */
  const relBox = (v, data, s) => {
    if (v.type === 'detail') { const r = v.detail.r * s; return [-r, -r, r, r + 0.5]; }
    const c = viewCenter(sh(), v, data) || [0, 0];
    const bb = data?.bbox || [-0.5, -0.5, 0.5, 0.5];
    return [(bb[0] - c[0]) * s, -(bb[3] - c[1]) * s, (bb[2] - c[0]) * s, -(bb[1] - c[1]) * s + 0.55];
  };
  const fits = (at, rel) => at[0] + rel[0] >= -1e-6 && at[1] + rel[1] >= -1e-6 && at[0] + rel[2] <= paperW + 1e-6 && at[1] + rel[3] <= paperH + 1e-6;
  const sizeWords = (rel) => `${(rel[2] - rel[0]).toFixed(2)}" x ${(rel[3] - rel[1]).toFixed(2)}"`;
  /** The views worth moving or scaling to make room: the ones named, else the biggest model views. */
  const roomFix = (names, s, what) => {
    const big = sh().views.filter((v) => v.type !== 'detail').map((v) => { const b = viewBox(v); return { label: v.label || v.type, a: (b[2] - b[0]) * (b[3] - b[1]) }; }).sort((a, b) => b.a - a.a).map((x) => x.label);
    const who = [...new Set(names.filter((n) => n !== 'the title block' && !/^a (dimension|note|balloon|mark|draft|cloud)$/.test(n)))];
    const list2 = (who.length ? who : big).slice(0, 3);
    return `There is no room on the sheet for ${what} (${s}) clear of the title block and the other views: ${list2.length ? `move ${list2.join(', ')} (edit_view at_paper) or scale ${list2.length === 1 ? 'it' : 'them'} down (edit_view scale), ` : ''}give this view a smaller scale or an at_paper, or put it on another sheet`;
  };
  /** Constrain a paper point the way the GUI's drag does: a view lined up with its parent moves only along its line. */
  const constrain = (v, q) => {
    const parent = sh().views.find((x) => x.id === v.parent);
    if (!parent) return { at: q, kept: false };
    const ax = alignAxis(v);
    if (ax === 'x') return { at: [q[0], parent.at[1]], kept: Math.abs(q[1] - parent.at[1]) > 1e-6 };
    if (ax === 'y') return { at: [parent.at[0], q[1]], kept: Math.abs(q[0] - parent.at[0]) > 1e-6 };
    if (ax?.dir) { const k = (q[0] - parent.at[0]) * ax.dir[0] + (q[1] - parent.at[1]) * ax.dir[1]; const at = [parent.at[0] + ax.dir[0] * k, parent.at[1] + ax.dir[1] * k]; return { at, kept: Math.hypot(at[0] - q[0], at[1] - q[1]) > 1e-6 }; }
    return { at: q, kept: false };
  };
  /** Slide a new view out from its parent along `slide` (paper, unit) to the first spot clear of the rest: at, or null. */
  const slideOut = (parent, slide, rel, skip = new Set()) => {
    const pr = viewBox(parent);
    const corners = (b) => [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]];
    const kMin = Math.max(...corners(pr).map((q) => (q[0] - parent.at[0]) * slide[0] + (q[1] - parent.at[1]) * slide[1])) + Math.max(...corners(rel).map((q) => -(q[0] * slide[0] + q[1] * slide[1]))) + 0.4;
    const B = bounds();
    const obs = standing().filter((o) => !skip.has(o.owner));
    const far = Math.hypot(paperW, paperH);
    for (let k = kMin; k <= far; k += 0.125) {
      const at = [parent.at[0] + slide[0] * k, parent.at[1] + slide[1] * k];
      const b = [at[0] + rel[0], at[1] + rel[1], at[0] + rel[2], at[1] + rel[3]];
      if (b[0] < B[0] - 1e-9 || b[1] < B[1] - 1e-9 || b[2] > B[2] + 1e-9 || b[3] > B[3] + 1e-9) {
        // gone past the paper's edge that way: nothing further out will fit
        if ((slide[0] > 0 && b[2] > B[2]) || (slide[0] < 0 && b[0] < B[0]) || (slide[1] > 0 && b[3] > B[3]) || (slide[1] < 0 && b[1] < B[1])) break;
        continue;
      }
      if (!obs.some((o) => boxesMeet(b, o.box, 0.25))) return { at };
    }
    // who stands on its line
    const names = [];
    for (let k = kMin; k <= far; k += 0.25) {
      const at = [parent.at[0] + slide[0] * k, parent.at[1] + slide[1] * k];
      const b = [at[0] + rel[0], at[1] + rel[1], at[0] + rel[2], at[1] + rel[3]];
      names.push(...inTheWay(b, obs, 0.25));
    }
    return { at: null, names };
  };
  /** A free spot for a view's box anywhere on the drawing area, nearest `prefer`. */
  const spotFor = (rel, prefer, skip = new Set()) => {
    const size = [rel[2] - rel[0], rel[3] - rel[1]];
    const obs = standing().filter((o) => !skip.has(o.owner)).map((o) => o.box);
    const c = freeSpot({ bounds: bounds(), obstacles: obs, size, prefer: prefer ? [prefer[0] + (rel[0] + rel[2]) / 2, prefer[1] + (rel[1] + rel[3]) / 2] : null });
    return c ? [c[0] - (rel[0] + rel[2]) / 2, c[1] - (rel[1] + rel[3]) / 2] : null;
  };

  // ------------------------------------------------------------------ answers
  const viewRow = (v) => {
    const S = sh();
    const e = w.model?.views?.find((x) => x.id === v.id);
    const parent = v.parent ? S.views.find((x) => x.id === v.parent) : null;
    const b = viewBox(v);
    const secDet = v.type === 'section' || v.type === 'detail' || v.type === 'ductsection';
    const row = {
      id: v.id, label: v.label ?? null, kind: v.type, ...(v.explode ? { exploded: true } : {}),
      parent: parent ? { id: parent.id, label: parent.label } : null,
      ...(v.type === 'base' ? { orientation: v.orient || 'front' } : {}), ...(v.type === 'projected' ? { direction: v.side } : {}),
      at_paper: R2(v.at), box_paper: R2(b), scale: scaleText(scaleOf(S, v)), scale_number: r4(scaleOf(S, v)), scale_own: OWN_SCALE.has(v.type) && (!MAY_FOLLOW(v) || v.scale > 0),
      ...(v.type === 'section' ? { in_line: !v.offLine } : {}),
      ...(MODEL(v) ? { style: styleOf(S, v) === 'hidden' ? 'hidden' : 'visible', style_own: !!v.style, tangent_edges: v.tangent !== false } : {}),
      label_text: e ? [e.label, e.sublabel].filter(Boolean).join(' / ') : null, show_label: v.showLabel !== false,
      show_scale: secDet ? v.showScale !== false : !!v.showScale, label_at_paper: e?.labelAt ? R2(e.labelAt) : null, label_offset: v.labelOff ? R2(v.labelOff) : null,
      bodies: MODEL(v) || v.type === 'detail' ? viewAllBodies(app, dw, v.type === 'detail' ? parent || v : v, S).map(nameOf) : undefined,
      // the bodies it leaves out as drawn (its own list, or its parent's when it follows it)
      hidden_bodies: hiddenOf(S, v).map((id) => ({ id, name: nameOf(id) })),
      ...(MODEL(v) || v.type === 'detail' ? { hidden_list: followsParent(S, v) ? 'from its parent' : Array.isArray(v.hideBodies) ? 'its own' : 'none' } : {}),
      children: dependents(S, v.id).filter((x) => x.parent === v.id).map((x) => x.label || x.type),
    };
    if (v.section) row.section = { letter: v.section.letter };
    if (v.detail) row.detail = { letter: v.detail.letter, radius_in: r4(v.detail.r) };
    const d = w.viewData.get(v.type === 'detail' ? v.parent : v.id);
    if (d?.error) row.error = d.error;
    return row;
  };
  const viewBoxes = () => sh().views.map((v) => ({ label: v.label || v.type, box: viewBox(v) }));
  const titleRow = () => {
    const S = sh();
    const t = titleFields(dw, si, { scaleText: sheetScaleText(dw, S), prefs: { company: app.prefs.drawingCompany || '', logo: app.prefs.drawingLogo || '' } });
    const own = { ...(dw.title || {}), ...(S.title || {}) };
    return {
      project: t.project, title: t.title, heading: sheetHeading(dw, S), drawn: t.drawn, date: t.date, approved: t.approved, checked: t.checked, code: t.code, dwg_no: t.dwgNo, rev: t.rev,
      weight: t.weight, scale: t.scale, scale_auto: own.scale == null && S.scale == null, size: t.size, sheet: t.sheet, company: t.company, logo: t.logo ? `a picture (${Math.round(String(t.logo).length * 0.75 / 1024)} KB)` : null,
      ...(Object.keys(t.custom || {}).length || customFields(dw.titleBlock).length ? { custom: { ...Object.fromEntries(customFields(dw.titleBlock).map((k) => [k, ''])), ...(t.custom || {}) } } : {}),
      ...(hasField(dw.titleBlock, 'notes') ? { notes: t.notes } : {}), ...(hasField(dw.titleBlock, 'revisions') ? { revisions: typeof t.revisions === 'string' ? t.revisions : '' } : {}),
      fields_of_this_sheet: !!S.title,
    };
  };
  const balloonRows = () => {
    const S = sh();
    return S.balloons.map((b) => {
      const e = w.model?.balloons?.find((x) => x.id === b.id);
      const v = S.views.find((x) => x.id === b.view);
      return { id: b.id, view: v?.label || b.view, body: nameOf(b.body), item: w.parts.items.get(b.body) ?? null, text: e?.text ?? null, ...(b.text ? { override: b.text } : {}), at_paper: e ? R2([e.x, e.y]) : null };
    });
  };
  const noteRows = () => sh().notes.map((n) => {
    const e = w.model?.notes?.find((x) => x.id === n.id);
    return { id: n.id, text: n.text, at_paper: e ? R2([e.x, e.y]) : R2(n.at), height: n.size || 0.125, bold: !!n.bold, color: /^#d0/i.test(n.color || '') ? 'red' : 'black', align: n.align === 'middle' ? 'center' : 'left', ...(n.view ? { view: sh().views.find((v) => v.id === n.view)?.label || n.view } : {}), ...(n.leader ? { leader: true } : {}) };
  });
  const partsRows = () => w.parts.rows.map((r) => ({ item: r.item, qty: r.qty, description: r.desc || r.name, bodies: (r.bodies || []).map(nameOf) }));
  const ensureParts = async () => { if (!w.parts.rows.length) w.parts = await partsList(app, dw, { denom: dw.style?.partsDenom || 16, sheet: sh() }); return w.parts; };
  const out = (extra = {}) => {
    const ov = overlapping(viewBoxes());
    return { drawing: dw.name, sheet: si + 1, sheet_name: sh().name, ...extra, ...(ov.length ? { overlapping_views: ov } : {}) };
  };

  // ================================================================== list
  if (action === 'list') {
    await ensureParts();
    const B = bounds();
    return out({
      paper: `${paperW} x ${paperH} in`, drawing_area_paper: R2(B), title_block_paper: R2(tbBox()),
      views: sh().views.map(viewRow), title_block: titleRow(), balloons: balloonRows(), notes: noteRows(), parts_list: partsRows(),
      tables: sh().tables.map((t) => ({ id: t.id, kind: t.kind || 'parts', title: t.title ?? null, box_paper: (() => { const s = standing().find((x) => x.id === t.id); return s ? R2(s.box) : null; })() })),
    });
  }

  // ================================================================== add_view
  if (action === 'add_view') {
    const kind = lc(p.kind || 'base');
    const S = sh();
    const wantScale = p.scale !== undefined && p.scale !== null && p.scale !== '' && lc(p.scale) !== 'auto' ? scaleValue(p.scale) : null;
    const at0 = p.at_paper !== undefined ? P2(p.at_paper, 'at_paper') : null;
    const labelOpt = p.label !== undefined ? String(p.label) : null;
    let v, data, undo, note = null;
    const done = async () => {
      if (p.show_label !== undefined) v.showLabel = !!p.show_label;
      if (p.show_scale !== undefined) v.showScale = !!p.show_scale;
      await w.edit(undo, (d2, s2) => { s2.views.push(v); });
      // (0.118.0 c118y) 1/4 in clear of the tables, the title block and the notes as they stand now (a parts list grows
      // with the bodies a new view brings): a view that came out closer is moved to the nearest free spot, in the same
      // undo step; one placed by at_paper stays and the answer names what it runs into
      const near = () => {
        const mine = standing().find((o) => o.id === v.id);
        return mine ? standing().filter((o) => o.owner !== v.id && (o.kind === 'table' || o.kind === 'titleblock' || o.kind === 'note' || o.kind === 'view') && boxesMeet(mine.box, o.box, 0.25 - 1e-6)) : [];
      };
      let close = near();
      if (close.length && !at0 && (v.type === 'base' || v.type === 'detail' || v.offLine || !alignAxis(v))) {
        const o = sh().views.find((x) => x.id === v.id);
        const rel = o.type === 'detail' ? relBox(o, null, o.scale) : relBox(o, w.viewData.get(o.id), scaleOf(sh(), o));
        const at = spotFor(rel, o.at, new Set([o.id]));
        if (at) { o.at = at; await w.refresh({ recompute: false }); close = near(); }
      }
      w.sel.clear(); w.sel.add(v.id); w.render();
      const added = sh().views.find((x) => x.id === v.id);
      if (close.length) note = [note, `it stands within 1/4 in of ${[...new Set(close.map((o) => o.label))].join(', ')} (edit_view at_paper moves it)`].filter(Boolean).join('; ');
      return out({ added: v.id, view: viewRow(added), ...(note ? { note } : {}) });
    };
    if (kind === 'base') {
      const orient = p.orientation ? lc(p.orientation) : 'front';
      if (!Object.hasOwn(ORIENTS, orient)) fail(`orientation: one of ${Object.keys(ORIENTS).join(', ')}`);
      let bodies = null;
      if (p.component !== undefined && p.component !== null && p.component !== '') {
        if (p.bodies) fail('bodies or component, not both');
        let id;
        try { id = app.findComp(p.component); } catch (e) { fail(`component: ${e.message}`); }
        if (id === null) fail('component: a component by name ("Bracket" or "Bracket:1"); leave it out for the sheet\'s bodies');
        bodies = app.compBodies(id).filter((b) => app.vp.bodies.has(b));
        if (!bodies.length) fail(`component: ${app.compLabel(id)} has no bodies to draw`);
      } else if (p.bodies !== undefined) {
        bodies = [...new Set(bodyIds(p.bodies, 'bodies'))];
        if (!bodies.length) fail('bodies: the bodies the view shows (names from get_state); leave it out for the sheet\'s bodies');
      }
      const style = p.style ? (['hidden', 'visible'].includes(lc(p.style)) ? lc(p.style) : fail('style: hidden (visible and hidden lines) or visible')) : (ORIENTS[orient].iso ? 'visible' : 'hidden');
      v = { id: did('v'), type: 'base', orient, scale: 1, at: [0, 0], style, tangent: p.tangent_edges !== false, label: labelOpt ?? ORIENTS[orient].title, ...(bodies ? { bodies } : {}) };
      if (p.show_label === false) v.showLabel = false;
      data = await w.engine.compute(dw, S, v);
      if (data?.error) fail(`The view cannot be drawn: ${data.error}`);
      undo = 'Base View';
      // the scale: given, else the GUI's (the sheet's base view's, else one that fits ~40% of the sheet), smaller when it has no room
      const ext = data?.bbox ? [Math.max(data.bbox[2] - data.bbox[0], 0.5), Math.max(data.bbox[3] - data.bbox[1], 0.5)] : [24, 24];
      const first = S.views.find((x) => x.type === 'base');
      let s = wantScale ?? (first ? first.scale : fitScale(ext, [paperW * 0.42, paperH * 0.36], form));
      v.scale = s;
      if (at0) { v.at = at0; if (!fits(at0, relBox(v, data, s))) fail(`at_paper: the view (${sizeWords(relBox(v, data, s))} at ${scaleText(s)}) would run off the ${paperW} x ${paperH} sheet there`); return done(); }
      const tries = wantScale ? [s] : [s, ...scaleList(form).filter((x) => x < s - 1e-12)];
      for (const t of tries) {
        const at = spotFor(relBox(v, data, t), null);
        if (at) { v.scale = t; v.at = at; if (t !== s) note = `scaled down to ${scaleText(t)} to find room on the sheet`; return done(); }
      }
      fail(roomFix([], `${sizeWords(relBox(v, data, s))} at ${scaleText(s)}`, 'the base view'));
    }
    if (kind === 'projected') {
      const parent = viewOf(p.parent, { model: true, what: 'parent' });
      const side = lc(p.direction || '').replace(/^above$/, 'top').replace(/^below$/, 'bottom');
      if (!PROJ_SIDES.includes(side)) fail(`direction: where it goes from its parent on the paper (third angle: it looks from that side): ${PROJ_SIDES.join(', ')}`);
      if (wantScale) fail(`scale: a projected view takes its parent's scale (${scaleText(scaleOf(S, parent))}); change ${parent.label}'s (edit_view scale) and its projected views follow`);
      v = { id: did('v'), type: 'projected', parent: parent.id, side, at: [0, 0], label: '', ...bodiesFrom(S, parent) };
      v.label = labelOpt ?? projectedTitle({ ...S, views: [...S.views, v] }, v, dw.style?.angle);
      if (p.show_label === false) v.showLabel = false;
      data = await w.engine.compute(dw, S, v);
      if (data?.error) fail(`The view cannot be drawn: ${data.error}`);
      undo = 'Projected View';
      const s = scaleOf(S, parent), rel = relBox(v, data, s);
      if (at0) { const c = constrain({ ...v, parent: parent.id }, at0); v.at = c.at; if (c.kept) note = `kept in line with ${parent.label}: at_paper ${R2(c.at).join(', ')}`; if (!fits(v.at, rel)) fail(`at_paper: the view (${sizeWords(rel)}) would run off the sheet there`); return done(); }
      const slide = { right: [1, 0], left: [-1, 0], top: [0, -1], bottom: [0, 1], 'iso-tr': [Math.SQRT1_2, -Math.SQRT1_2], 'iso-tl': [-Math.SQRT1_2, -Math.SQRT1_2], 'iso-br': [Math.SQRT1_2, Math.SQRT1_2], 'iso-bl': [-Math.SQRT1_2, Math.SQRT1_2] }[side];
      const r = slideOut(parent, slide, rel);
      if (!r.at) fail(roomFix(r.names, `${sizeWords(rel)} at ${scaleText(s)}`, `the ${v.label} ${side.startsWith('iso') ? 'off' : `${side === 'top' ? 'above' : side === 'bottom' ? 'below' : `${side} of`}`} ${parent.label}`));
      v.at = r.at;
      return done();
    }
    if (kind === 'section') {
      const parent = viewOf(p.parent, { model: true, what: 'parent' });
      if (parent.type !== 'base' && parent.type !== 'projected') fail(`parent: a section is cut in a base or projected view (${parent.label} is ${parent.type === 'aux' ? 'an auxiliary' : `a ${parent.type}`} view)`);
      const { d, toV } = geo(parent);
      let a, b;
      if (p.through !== undefined) {
        if (p.plane !== undefined) fail('through or plane, not both');
        if (!Array.isArray(p.through) || p.through.length !== 2) fail('through: the cut line\'s two ends, model points [[x, y, z], [x, y, z]]');
        a = toV(P3(p.through[0], 'through[0]')); b = toV(P3(p.through[1], 'through[1]'));
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) fail(`through: the two points are on each other in ${parent.label}; give two points apart across the view`);
      } else if (p.plane !== undefined) {
        const pl = p.plane || {};
        const r = planeCutLine(d.frame, P3(pl.point, 'plane.point'), P3(pl.normal, 'plane.normal'), d.bbox);
        if (r.why) fail(r.why);
        ({ a, b } = r);
      } else fail('through (two model points the cut line runs through) or plane ({point, normal}: the cutting plane, seen edge on in the parent)');
      let look;
      if (Array.isArray(p.look)) { const q = P3(p.look, 'look'); look = toV(q); }
      else if (typeof p.look === 'string' && PAPER_WAYS[lc(p.look)]) look = PAPER_WAYS[lc(p.look)];
      else fail('look: the way the section looks (its arrows point that way): left, right, up or down on the paper, or a model direction [x, y, z]');
      const tw = towardOf(a, b, look);
      if (tw.why) fail(tw.why);
      const letter = p.letter ? String(p.letter).trim().toUpperCase() : nextLetter(dw);
      if (!LETTERS.test(letter)) fail('letter: one or two capital letters, not I, O, Q, S, X or Z (such as A or B)');
      for (const s2 of dw.sheets) for (const x of s2.views) if ((x.section?.letter || x.detail?.letter || x.cut?.letter) === letter) fail(`letter: ${letter} is ${x.label || 'another view'}'s already (leave letter out for the next free one, ${nextLetter(dw)})`);
      v = { id: did('v'), type: 'section', parent: parent.id, section: { a, b, toward: tw.toward, letter }, at: [0, 0], style: 'visible', label: labelOpt ?? `SECTION ${letter}-${letter}`, ...bodiesFrom(S, parent) };
      // (0.118.0 c118y) a scale of its own (as a removed section is often drawn bigger); none: its parent's
      if (wantScale) v.scale = wantScale;
      if (p.show_label === false) v.showLabel = false;
      if (p.show_scale === false) v.showScale = false;
      data = await w.engine.compute(dw, S, v);
      if (data?.error) fail(`The section cannot be drawn: ${data.error}`);
      undo = 'Section View';
      const s = scaleOf({ ...S, views: [...S.views, v] }, v), rel = relBox(v, data, s);
      // the way it looks on the paper, and the side the drafting standard puts it: third angle on the side it is looked
      // from (its arrows point away from it), first angle on the side its arrows point to
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], t = [tw.toward[0] - m[0], -(tw.toward[1] - m[1])];
      const first = dw.style?.angle === 'first';
      const lookP = [-t[0], -t[1]];
      const ax = alignAxis(v);
      const unit = (q) => { const l = Math.hypot(q[0], q[1]) || 1; return [q[0] / l, q[1] / l]; };
      let slide = ax === 'x' ? [Math.sign(t[0]), 0] : ax === 'y' ? [0, Math.sign(t[1])] : unit(t);
      if (first) slide = [-slide[0], -slide[1]];
      const sideWord = (q) => (Math.abs(q[0]) < 0.2 ? (q[1] < 0 ? 'above' : 'below') : Math.abs(q[1]) < 0.2 ? (q[0] < 0 ? 'left of' : 'right of') : 'beside');
      const wayWord = (q) => (Math.abs(q[0]) < 0.2 ? (q[1] < 0 ? 'up' : 'down') : Math.abs(q[1]) < 0.2 ? (q[0] < 0 ? 'left' : 'right') : null);
      if (at0) {
        if (p.in_line === true) { const c = constrain(v, at0); v.at = c.at; if (c.kept) note = `kept in line with ${parent.label}: at_paper ${R2(c.at).join(', ')}`; }
        else {
          v.at = at0;
          // anywhere on the sheet: off its projection line it is a removed section (its letters say where it is cut)
          const c = constrain(v, at0);
          if (c.kept || p.in_line === false) { v.offLine = true; note = `${v.label} stands off its projection line from ${parent.label} (a removed section: its letters tie it to the cut line); in_line: true puts it back on the line`; }
        }
        if (!fits(v.at, rel)) fail(`at_paper: the view (${sizeWords(rel)}) would run off the sheet there`);
        return done();
      }
      if (p.in_line === false) {
        // off the line, the nearest free spot to the side the standard puts it
        const pr = viewBox(parent);
        const want = [(pr[0] + pr[2]) / 2 + slide[0] * ((pr[2] - pr[0]) / 2 + (rel[2] - rel[0]) / 2 + 0.5), (pr[1] + pr[3]) / 2 + slide[1] * ((pr[3] - pr[1]) / 2 + (rel[3] - rel[1]) / 2 + 0.5)];
        const at = spotFor(rel, want);
        if (!at) fail(roomFix([], `${sizeWords(rel)} at ${scaleText(s)}`, v.label));
        v.at = at; v.offLine = true; note = `${v.label} stands off its projection line from ${parent.label} (in_line: false)`;
        return done();
      }
      const r = slideOut(parent, slide, rel);
      if (r.at) { v.at = r.at; return done(); }
      if (!ax) { const at = spotFor(rel, parent.at); if (at) { v.at = at; return done(); } }
      // no room there: say where the standard puts it and why, what the room is, and where there is room
      const lw = wayWord(lookP), side = sideWord(slide), other = sideWord([-slide[0], -slide[1]]);
      const why = `a section looking ${lw || 'that way'} goes ${side} ${parent.label} (${first ? 'first-angle projection: on the side its arrows point to' : 'third-angle projection: on the side it is looked from, its arrows pointing away from it'})`;
      const back = slideOut(parent, [-slide[0], -slide[1]], rel);
      const anywhere = back.at ? null : spotFor(rel, parent.at);
      const ways = { up: 'down', down: 'up', left: 'right', right: 'left' };
      const alt = back.at
        ? ` There is room ${other} it: look ${lw ? `"${ways[lw]}"` : 'the other way'} puts a section there (it looks the other way), or at_paper ${JSON.stringify(R2(back.at))} with in_line false keeps this look and stands it there off the projection line.`
        : anywhere ? ` at_paper ${JSON.stringify(R2(anywhere))} has room (off the projection line).` : '';
      const names = [...new Set(r.names.filter((n) => n !== 'the title block' && !/^a (dimension|note|balloon|mark|draft|cloud)$/.test(n)))];
      fail(`There is no room ${side} ${parent.label} for ${v.label} (${sizeWords(rel)} at ${scaleText(s)}) clear of the title block and the other views${names.length ? ` (in its way: ${names.join(', ')})` : ''}: ${why}.${alt} Or make room: move ${(names.length ? names : [parent.label]).join(', ')} (edit_view at_paper) or give the section a smaller scale (scale).`);
    }
    if (kind === 'detail') {
      const parent = viewOf(p.parent, { model: true, what: 'parent' });
      const { toV } = geo(parent);
      const c = toV(P3(p.center, 'center'));
      const r = Number(p.radius);
      if (!(r > 0)) fail('radius: the detail circle\'s radius in model inches (such as 1.5)');
      const ps = scaleOf(S, parent);
      let s = wantScale;
      if (!s) { s = snapScale(2 * ps, form); for (const k of [4, 8]) if (2 * r * s < 1.6) s = snapScale(k * ps, form); }
      const letter = p.letter ? String(p.letter).trim().toUpperCase() : nextLetter(dw);
      if (!LETTERS.test(letter)) fail('letter: one or two capital letters, not I, O, Q, S, X or Z (such as A or B)');
      for (const s2 of dw.sheets) for (const x of s2.views) if ((x.section?.letter || x.detail?.letter || x.cut?.letter) === letter) fail(`letter: ${letter} is ${x.label || 'another view'}'s already (leave letter out for the next free one, ${nextLetter(dw)})`);
      v = { id: did('v'), type: 'detail', parent: parent.id, detail: { c, r, letter }, scale: s, at: [0, 0], label: labelOpt ?? `DETAIL ${letter}` };
      if (p.show_label === false) v.showLabel = false;
      if (p.show_scale === false) v.showScale = false;
      undo = 'Detail View';
      const rel = relBox(v, null, s);
      if (at0) { v.at = at0; if (!fits(at0, rel)) fail(`at_paper: the detail (${sizeWords(rel)} at ${scaleText(s)}) would run off the sheet there`); return done(); }
      const pr = viewBox(parent);
      const at = spotFor(rel, [pr[2] + 0.5 - rel[0], (pr[1] + pr[3]) / 2]);
      if (!at) fail(roomFix([], `${sizeWords(rel)} at ${scaleText(s)}`, `DETAIL ${letter}`));
      v.at = at;
      return done();
    }
    fail('kind: base, projected, section or detail (drawing_symbols aux_view adds an auxiliary view)');
  }

  // ================================================================== edit_view
  if (action === 'edit_view') {
    const S = sh();
    const v = viewOf(p.view);
    const ch = {};
    const notes = [];
    if (p.scale !== undefined) {
      if (!OWN_SCALE.has(v.type)) {
        const par = S.views.find((x) => x.id === v.parent);
        fail(v.type === 'plan' || v.type === 'ductsection' ? 'scale: a duct plan\'s or duct section\'s scale is set by drawing_sheet edit_view' : `scale: ${v.label} takes ${par?.label || 'its parent'}'s scale (${scaleText(scaleOf(S, v))}); change ${par?.label || 'the parent'}'s and it follows`);
      }
      if (MAY_FOLLOW(v) && (p.scale === null || lc(p.scale) === 'parent')) ch.scale = null;
      else ch.scale = scaleValue(p.scale);
    }
    let at = null;
    // (0.118.0 c118y) a section may stand anywhere: off its projection line it is a removed section (in_line false);
    // in_line true puts it back on the line (at_paper slid onto it)
    if (p.in_line !== undefined && v.type !== 'section') fail(`in_line: only a section view stands on or off its projection line (${v.label} is ${v.type === 'aux' ? 'an auxiliary' : `a ${v.type}`} view${v.type === 'projected' || v.type === 'aux' ? ', always in line with its parent' : ''})`);
    if (v.type === 'section' && p.in_line !== undefined) ch.offLine = p.in_line === false;
    if (p.at_paper !== undefined || (v.type === 'section' && p.in_line === true && v.offLine)) {
      const q = p.at_paper !== undefined ? P2(p.at_paper, 'at_paper') : v.at;
      const c = constrain({ ...v, offLine: false }, q);
      if (v.type === 'section' && p.in_line !== true && c.kept) {
        at = q; ch.offLine = true;
        notes.push(`${v.label} stands off its projection line from ${S.views.find((x) => x.id === v.parent)?.label || 'its parent'} (a removed section: its letters tie it to the cut line); in_line: true puts it back on the line`);
      } else {
        at = c.at;
        if (c.kept) notes.push(`kept in line with its parent: at_paper ${R2(at).join(', ')}`);
        if (v.type === 'section' && v.offLine && !('offLine' in ch)) ch.offLine = false;
      }
    }
    // (0.118.0 c118y) the line style and tangent edges, as Edit View's Style and Tangent edges
    if (p.style !== undefined) {
      if (!MODEL(v)) fail(`style: ${v.label} has no line style (a ${v.type} view)${v.type === 'detail' ? '; a detail view draws its parent\'s lines: set the parent\'s style' : ''}`);
      const st = lc(p.style).replace(/^visible and hidden$|^visible_and_hidden$/, 'hidden').replace(/^visible only$/, 'visible');
      if (st === 'parent' || st === 'from the parent view') { if (v.type !== 'projected') fail('style: "parent" is for a projected view (it draws as its parent does); hidden (visible and hidden lines) or visible'); ch.style = null; }
      else if (st === 'hidden' || st === 'visible') ch.style = st;
      else fail(`style: hidden (visible and hidden lines) or visible (visible lines only)${v.type === 'projected' ? ', or parent (as its parent view)' : ''}`);
    }
    if (p.tangent_edges !== undefined) {
      if (!MODEL(v)) fail(`tangent_edges: ${v.label} has no tangent edges of its own (a ${v.type} view)`);
      ch.tangent = !!p.tangent_edges;
    }
    if (p.label !== undefined) ch.label = String(p.label);
    if (p.show_label !== undefined) ch.showLabel = !!p.show_label;
    if (p.show_scale !== undefined) ch.showScale = !!p.show_scale;
    if (p.label_at !== undefined) {
      if (p.label_at === null || lc(p.label_at) === 'auto') ch.labelOff = null;
      else { const q = P2(p.label_at, 'label_at'); ch.labelOff = q; }
    }
    if (p.letter !== undefined) {
      const rec = v.section || v.detail;
      if (!rec) fail(`letter: ${v.label} is no section or detail view`);
      const L = String(p.letter).trim().toUpperCase();
      if (!LETTERS.test(L)) fail('letter: one or two capital letters, not I, O, Q, S, X or Z');
      for (const s2 of dw.sheets) for (const x of s2.views) if (x !== v && (x.section?.letter || x.detail?.letter || x.cut?.letter) === L) fail(`letter: ${L} is ${x.label || 'another view'}'s already`);
      ch.letter = L;
    }
    let hide = null, allHidden = false;
    const hideAsked = p.hide_bodies !== undefined || p.show_bodies !== undefined;
    if (hideAsked) {
      if (!MODEL(v)) fail(v.type === 'detail' ? `hide_bodies: a detail view shows its parent's lines: hide the bodies on ${S.views.find((x) => x.id === v.parent)?.label || 'its parent'}` : `hide_bodies: ${v.label} is not a view of the model`);
      const shows = viewAllBodies(app, dw, v, S);
      const cur = hiddenOf(S, v);
      hide = [...cur];
      for (const id of bodyIdsIn(p.hide_bodies, 'hide_bodies', shows, v.label)) if (!isHidden(hide, id)) hide.push(id);
      if (p.show_bodies === 'all' || p.show_bodies === true) hide = [];
      else for (const id of bodyIds(p.show_bodies, 'show_bodies')) hide = hide.filter((x) => x !== id);
      allHidden = shows.length > 0 && shows.every((id) => isHidden(hide, id));
      // the same bodies as it leaves out now: nothing to set (a view that follows its parent keeps following it)
      if (hide.length === cur.length && hide.every((x) => cur.includes(x))) hide = null;
      if (allHidden) notes.push(`every body ${v.label} shows is hidden: the view says so on the sheet (show_bodies brings them back)`);
    }
    if (!Object.keys(ch).length && !at && !hideAsked) fail('Nothing to change: give at_paper, scale, label, show_label, show_scale, label_at, letter, style, tangent_edges, in_line (a section), hide_bodies or show_bodies');
    // nothing that differs: no undo step
    const same = (!at || (Math.abs(at[0] - v.at[0]) < 1e-9 && Math.abs(at[1] - v.at[1]) < 1e-9))
      && (!('scale' in ch) || (ch.scale === null ? !(v.scale > 0) : Math.abs((v.scale || 0) - ch.scale) < 1e-12))
      && (!('label' in ch) || ch.label === v.label) && (!('showLabel' in ch) || ch.showLabel === (v.showLabel !== false))
      && (!('showScale' in ch) || ch.showScale === ((v.type === 'section' || v.type === 'detail' || v.type === 'ductsection') ? v.showScale !== false : !!v.showScale))
      && (!('labelOff' in ch) || JSON.stringify(ch.labelOff) === JSON.stringify(v.labelOff ?? null))
      && (!('letter' in ch) || ch.letter === (v.section || v.detail).letter)
      && (!('offLine' in ch) || ch.offLine === !!v.offLine)
      && (!('style' in ch) || (ch.style ?? null) === (v.style ?? null))
      && (!('tangent' in ch) || ch.tangent === (v.tangent !== false))
      && !hide;
    if (same) return out({ edited: v.id, unchanged: true, view: viewRow(v), ...(notes.length ? { note: notes.join('; ') } : {}) });
    if (at) {
      // the paper it needs at its (new) scale
      const s = ch.scale ?? scaleOf(S, v);
      const d = w.viewData.get(v.type === 'detail' ? v.parent : v.id);
      const rel = v.type === 'detail' ? relBox(v, null, s) : d?.bbox ? relBox(v, d, s) : null;
      if (rel && !fits(at, rel)) fail(`at_paper: ${v.label} (${sizeWords(rel)} at ${scaleText(s)}) would run off the ${paperW} x ${paperH} sheet there`);
    }
    await w.edit('Edit view', (d2, s2) => {
      const o = s2.views.find((x) => x.id === v.id);
      if (at) {
        // its child views follow, as when it is dragged
        const dx = at[0] - o.at[0], dy = at[1] - o.at[1];
        for (const dep of dependents(s2, o.id)) dep.at = [dep.at[0] + dx, dep.at[1] + dy];
        o.at = at;
      }
      if ('scale' in ch) { if (ch.scale === null) delete o.scale; else o.scale = ch.scale; }
      if ('offLine' in ch) { if (ch.offLine) o.offLine = true; else delete o.offLine; }
      if ('style' in ch) { if (ch.style) o.style = ch.style; else delete o.style; }
      if ('tangent' in ch) o.tangent = ch.tangent;
      if ('label' in ch) o.label = ch.label;
      if ('showLabel' in ch) o.showLabel = ch.showLabel;
      if ('showScale' in ch) o.showScale = ch.showScale;
      if ('labelOff' in ch) { if (ch.labelOff) o.labelOff = ch.labelOff; else delete o.labelOff; }
      if ('letter' in ch) {
        const rec = o.section || o.detail, old = rec.letter;
        rec.letter = ch.letter;
        // the label follows the letter unless it is given (as the Edit window does)
        if (!('label' in ch) && typeof o.label === 'string') o.label = o.label.replace(new RegExp(`(^|[^A-Z])${old}(?=$|[^A-Z])`, 'g'), `$1${ch.letter}`);
      }
      // (B3's rules: the change carries on to the child views that agreed with this one)
      if (hide) { if (hide.length) setHidden(s2, o, hide); else showAllIn(s2, o); }
    });
    const nv = sh().views.find((x) => x.id === v.id);
    return out({ edited: v.id, view: viewRow(nv), children: dependents(sh(), v.id).map(viewRow), ...(notes.length ? { note: notes.join('; ') } : {}) });
  }

  // ================================================================== delete_view
  if (action === 'delete_view') {
    const S = sh();
    const keys = [].concat(p.views ?? p.view ?? []);
    if (!keys.length) fail('view (or views): the view(s) to delete, by label, id or place');
    const vs = [...new Set(keys.map((k) => viewOf(k)))];
    const plan = deletionOf(S, new Set(vs.map((x) => x.id)), (id) => w.item(id));
    if (plan.deps.length && !p.with_dependents) fail(`${plan.deps.map((d) => d.label || d.type).join(', ')} ${plan.deps.length === 1 ? 'depends' : 'depend'} on ${vs.map((x) => x.label).join(', ')}: pass with_dependents: true to delete ${plan.deps.length === 1 ? 'it' : 'them'} too (the Delete key asks the same)`);
    const gone = new Set([...vs, ...plan.deps].map((x) => x.id));
    const hung = { dimensions: S.dims.filter((d) => gone.has(d.view)).length, balloons: S.balloons.filter((b) => gone.has(b.view)).length, notes: S.notes.filter((n) => n.view && gone.has(n.view)).length };
    await w.edit('Delete', (d2, s2) => { applyDeletion(s2, plan); });
    w.sel.clear(); w.render();
    return out({ deleted: [...vs, ...plan.deps].map((x) => x.label || x.type), with_them: hung, views: sh().views.map((x) => x.label || x.type) });
  }

  // ================================================================== balloon
  if (action === 'balloon') {
    const op = lc(p.op || 'add');
    await ensureParts();
    const parts = w.parts;
    const S = sh();
    /** The body a balloon names and the point its leader ends on (view coordinates), in view v. */
    const target = (v, { body, item, point }) => {
      const { d, toV } = geo(v);
      const inView = d.bodies || [];
      let id = null;
      if (body !== undefined) id = bodyIdsIn([body], 'body', inView.map((x) => x.id), v.label, 'is not drawn in')[0];
      if (item !== undefined) {
        const row = parts.rows.find((r) => String(r.item) === String(item));
        if (!row) fail(`item: ${item} is not a row of the parts list (${parts.rows.map((r) => r.item).join(', ') || 'it is empty'})`);
        if (id) { if (!row.bodies.includes(id)) fail(`item: ${nameOf(id)} is item ${parts.items.get(id) ?? '?'}, not ${item}`); }
        else { id = row.bodies.find((b) => inView.some((x) => x.id === b)) || null; if (!id) fail(`item: no body of item ${item} (${row.desc || row.name}) is drawn in ${v.label}`); }
      }
      let pt = point !== undefined ? toV(P3(point, 'point')) : null;
      if (!id && pt) {
        // the smallest body box of the view that holds the point
        let area = Infinity;
        for (const b of inView) { if (!b.bbox || pt[0] < b.bbox[0] - 1e-6 || pt[0] > b.bbox[2] + 1e-6 || pt[1] < b.bbox[1] - 1e-6 || pt[1] > b.bbox[3] + 1e-6) continue; const a = (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]); if (a < area) { area = a; id = b.id; } }
        if (!id) fail(`point: no body of ${v.label} is there; give body or item`);
      }
      if (!id) fail('body (a body\'s name), item (a parts list item number) or point (a model point on the part)');
      if (!pt) pt = inView.find((x) => x.id === id)?.target || null;
      if (!pt) { const bb = inView.find((x) => x.id === id)?.bbox; pt = bb ? [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2] : null; }
      if (!pt) fail(`point: say where on ${nameOf(id)} the leader ends (a model point)`);
      return { id, pt };
    };
    const defaultAt = (v, pt) => {
      // out from the view's middle through the leader's end, past the view's box (as Auto Balloon spreads them)
      const X = w.xfs.get(v.id), rect = viewBox(v);
      const t = X.P(pt), cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2;
      let dx = t[0] - cx, dy = t[1] - cy;
      if (Math.hypot(dx, dy) < 1e-6) { dx = 1; dy = -1; }
      const R = [rect[0] - 0.6, rect[1] - 0.6, rect[2] + 0.6, rect[3] + 0.6];
      const k = Math.min(dx > 0 ? (R[2] - cx) / dx : dx < 0 ? (R[0] - cx) / dx : Infinity, dy > 0 ? (R[3] - cy) / dy : dy < 0 ? (R[1] - cy) / dy : Infinity);
      return [cx + dx * k, cy + dy * k];
    };
    if (op === 'add') {
      const v = viewOf(p.view, { model: true });
      const { id, pt } = target(v, p);
      let at = p.at_paper !== undefined ? P2(p.at_paper, 'at_paper') : defaultAt(v, pt);
      let moved = [];
      if (p.at_paper === undefined) {
        // (0.118.0 c118y) as Auto Balloon places one: clear of what stands on the sheet, its leader off the other views,
        // the dimensions and the captions where it can be, not crossing the view's other balloons' leaders
        const room = paperRoom(w, v), X = w.xfs.get(v.id), t = X.P(pt);
        const spot = balloonSpot({ want: at, target: t, around: viewBox(v), obstacles: room.obstacles, leaderAvoid: room.leaderAvoid, taken: room.balloons, bounds: room.bounds });
        if (spot) at = spot;
        const crossers = sh().balloons.filter((x) => x.view === v.id).map((x) => ({ t: X.P(x.p), o: { pos: [v.at[0] + x.off[0], v.at[1] + x.off[1]], b: x } }));
        const mine = { t, o: { pos: at } };
        const s0 = crossers.map((c) => c.o.pos.join());
        uncross([...crossers, mine]);
        at = mine.o.pos;
        moved = crossers.filter((c, k) => c.o.pos.join() !== s0[k]);
      }
      const b = { id: did('b'), view: v.id, body: id, p: pt, off: [at[0] - v.at[0], at[1] - v.at[1]], ...(p.text ? { text: String(p.text) } : {}) };
      await w.edit('Balloon', (d2, s2) => {
        // a balloon of the view whose leader crossed the new one's traded places with it
        for (const c of moved) { const o = s2.balloons.find((x) => x.id === c.o.b.id); if (o) o.off = [c.o.pos[0] - v.at[0], c.o.pos[1] - v.at[1]]; }
        s2.balloons.push(b);
      });
      return out({ added: b.id, balloons: balloonRows() });
    }
    if (op === 'edit') {
      const b = S.balloons.find((x) => x.id === p.id);
      if (!b) fail(`id: a balloon's id from list (${S.balloons.map((x) => x.id).join(', ') || 'the sheet has none'})`);
      const v = S.views.find((x) => x.id === b.view);
      const ch = {};
      if (p.body !== undefined || p.item !== undefined || p.point !== undefined) { const t = target(v, p); ch.body = t.id; ch.p = t.pt; }
      if (p.at_paper !== undefined) { const q = P2(p.at_paper, 'at_paper'); ch.off = [q[0] - v.at[0], q[1] - v.at[1]]; }
      if (p.text !== undefined) ch.text = String(p.text ?? '').trim();
      if (!Object.keys(ch).length) fail('Nothing to change: give at_paper, text ("" goes back to the item number), body, item or point');
      await w.edit('Edit balloon', (d2, s2) => {
        const o = s2.balloons.find((x) => x.id === b.id);
        if (ch.body) { o.body = ch.body; o.p = ch.p; }
        if (ch.off) o.off = ch.off;
        if ('text' in ch) { if (ch.text) o.text = ch.text; else delete o.text; }
      }, { recompute: false });
      return out({ edited: b.id, balloons: balloonRows() });
    }
    if (op === 'delete') {
      const ids = [].concat(p.ids ?? p.id ?? []);
      if (!ids.length) fail('ids: the balloons\' ids from list');
      for (const id of ids) if (!S.balloons.some((x) => x.id === id)) fail(`ids: ${id} is no balloon of this sheet`);
      await w.edit('Delete', (d2, s2) => { s2.balloons = s2.balloons.filter((x) => !ids.includes(x.id)); }, { recompute: false });
      return out({ removed: ids.length, balloons: balloonRows() });
    }
    if (op === 'auto') {
      const v = viewOf(p.view, { model: true });
      if (v.type !== 'base' && v.type !== 'projected') fail(`view: Auto Balloon works on a base or projected view (${v.label} is ${v.type === 'aux' ? 'an auxiliary' : `a ${v.type}`} view)`);
      const add = autoBalloonsFor(w, v, parts);
      if (!add) fail(`${v.label} has no geometry yet`);
      if (!add.length) return out({ added: 0, note: `Every part in ${v.label} already has a balloon`, balloons: balloonRows() });
      await w.edit('Auto Balloon', (d2, s2) => { s2.balloons.push(...add); });
      return out({ added: add.length, balloons: balloonRows() });
    }
    fail('op: add, edit, delete or auto');
  }

  // ================================================================== title_block
  if (action === 'title_block') {
    const S = sh();
    const f = p.fields && typeof p.fields === 'object' ? p.fields : {};
    const known = new Set([...Object.keys(TB_KEYS), 'heading', 'scale', 'company', 'logo', 'custom']);
    const person = personFieldsRefusal(Object.keys(f), `title_block sets ${[...known].join(', ')}`);
    if (person) fail(person);
    for (const k of Object.keys(f)) if (!known.has(k)) fail(`fields.${k}: not a title block field (${[...known].join(', ')})`);
    if (!Object.keys(f).length) fail(`fields: what to set, such as {"drawn": "JD", "date": "11/24/2026", "scale": "auto"} (${[...known].join(', ')})`);
    const own = customFields(dw.titleBlock);
    if (f.custom !== undefined) {
      if (!f.custom || typeof f.custom !== 'object') fail('fields.custom: { "<field name>": "value" }');
      for (const k of Object.keys(f.custom)) if (!own.includes(k)) fail(`fields.custom.${k}: this title block has ${own.length ? `the fields ${own.join(', ')}` : 'no fields of its own'}`);
    }
    // the logo: a .png / .jpg / .svg on this PC, or a data URL ("" takes it off), kept in the preferences as the Title Block window keeps it
    let logo;
    if (f.logo !== undefined) {
      const s = String(f.logo ?? '').trim();
      if (!s) logo = '';
      else if (/^data:image\/(png|jpe?g|svg\+xml);base64,/i.test(s)) logo = s;
      else {
        if (!/\.(png|jpe?g|svg)$/i.test(s)) fail('fields.logo: an absolute path to a .png, .jpg or .svg on this PC, or a data URL ("data:image/png;base64,..."); "" takes the logo off');
        let r;
        try { r = await host.readImageFile(s); } catch (e) { fail(`fields.logo: ${e.message || e}`); }
        const ext = (r.name.split('.').pop() || 'png').toLowerCase();
        const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
        let bin = '';
        for (let i = 0; i < r.bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, r.bytes.subarray(i, i + 0x8000));
        logo = `data:${mime};base64,${btoa(bin)}`;
      }
    }
    const val = (k) => String(f[k] ?? '').split(/\r?\n/).map((x) => x.trim()).join('\n').trim();
    const shopOwn = dw.shop ? new Set(['title', 'dwgNo', 'rev', 'notes', 'revisions']) : null;
    const before = titleRow();
    if (logo !== undefined) app.prefs.drawingLogo = logo;
    if (f.company !== undefined) app.prefs.drawingCompany = val('company');
    if (logo !== undefined || f.company !== undefined) app.savePrefs?.();
    const docKeys = Object.keys(f).filter((k) => k !== 'company' && k !== 'logo');
    if (docKeys.length) {
      await w.edit('Title block', (d, s) => {
        // where the Title Block window writes: a part's sheet its own fields, a shop drawing's sheets their own title,
        // number, notes and revisions (the job's fields on the drawing), else the drawing's
        const at = s.title ? s : d;
        const tgt = (key) => (shopOwn ? (shopOwn.has(key) ? (s.title ||= {}) : d.title) : (at.title ||= {}));
        const t0 = { ...(d.title || {}), ...(s.title || {}) };
        const oldHead = headingOf(t0.project, t0.title);
        for (const [k, key] of Object.entries(TB_KEYS)) {
          if (f[k] === undefined) continue;
          tgt(key)[key] = val(k);
          if (shopOwn && !shopOwn.has(key) && s.title) delete s.title[key];
        }
        const all = shopOwn ? d.title : at.title;
        if (f.scale !== undefined) all.scale = lc(f.scale) === 'auto' || val('scale') === '' ? null : val('scale');
        if (f.custom !== undefined) all.custom = { ...(all.custom || {}), ...Object.fromEntries(Object.entries(f.custom).map(([k, x]) => [k, String(x ?? '').trim()])) };
        const headAt = shopOwn ? s : at;
        if (f.heading !== undefined) headAt.heading = val('heading');
        else if (f.project !== undefined || f.title !== undefined) {
          // a heading that was the project and title written out follows them (one typed by hand stays)
          const cur = sheetHeading(d, s);
          const t1 = { ...(d.title || {}), ...(s.title || {}) };
          if (!cur || cur === oldHead) headAt.heading = headingOf(t1.project, t1.title);
        }
      }, { recompute: false });
    } else w.render();
    return out({ title_block: titleRow(), was: before });
  }

  // ================================================================== note
  if (action === 'note') {
    const op = lc(p.op || 'add');
    const S = sh();
    const rec = {};
    if (p.text !== undefined) { rec.text = String(p.text ?? '').replace(/\s+$/, ''); if (!rec.text) fail('text: the note\'s words (lines split by \\n)'); }
    if (p.height !== undefined) { const hgt = Number(p.height); if (!NOTE_SIZES.includes(hgt)) fail(`height: the letters' height in paper inches: ${NOTE_SIZES.join(', ')} (as the Text window offers)`); rec.size = hgt; }
    if (p.bold !== undefined) rec.bold = !!p.bold;
    if (p.color !== undefined) { const c = lc(p.color); if (c !== 'black' && c !== 'red') fail('color: black or red'); rec.color = c === 'red' ? '#d00000' : '#000'; }
    if (p.align !== undefined) { const a = lc(p.align); if (!['left', 'center', 'centre', 'middle'].includes(a)) fail('align: left or center'); rec.align = a === 'left' ? 'start' : 'middle'; }
    if (p.at_paper !== undefined) {
      const q = P2(p.at_paper, 'at_paper');
      if (q[0] < 0 || q[1] < 0 || q[0] > paperW || q[1] > paperH) fail(`at_paper: on the ${paperW} x ${paperH} sheet`);
      rec.at = q;
    }
    if (op === 'add') {
      if (!rec.text) fail('text: the note\'s words (lines split by \\n)');
      if (!rec.at) fail('at_paper: where the note starts (its first line\'s left end, or its middle when centered), paper inches from the top-left, y down');
      const n = { id: did('n'), at: rec.at, text: rec.text, size: rec.size ?? 0.125, color: rec.color ?? '#000', align: rec.align ?? 'start', bold: !!rec.bold };
      await w.edit('Text', (d2, s2) => { s2.notes.push(n); }, { recompute: false });
      return out({ added: n.id, notes: noteRows() });
    }
    if (op === 'edit') {
      const n = S.notes.find((x) => x.id === p.id);
      if (!n) fail(`id: a note's id from list (${S.notes.map((x) => x.id).join(', ') || 'the sheet has none'})`);
      if (rec.at && n.view) fail('at_paper: this note hangs on a view; move it in the DRAWING workspace or delete it and add a free one');
      if (!Object.keys(rec).length) fail('Nothing to change: give text, at_paper, height, bold, color or align');
      await w.edit('Edit text', (d2, s2) => { Object.assign(s2.notes.find((x) => x.id === n.id), rec); }, { recompute: false });
      return out({ edited: n.id, notes: noteRows() });
    }
    if (op === 'delete') {
      const ids = [].concat(p.ids ?? p.id ?? []);
      if (!ids.length) fail('ids: the notes\' ids from list');
      for (const id of ids) if (!S.notes.some((x) => x.id === id)) fail(`ids: ${id} is no note of this sheet`);
      await w.edit('Delete', (d2, s2) => { s2.notes = s2.notes.filter((x) => !ids.includes(x.id)); }, { recompute: false });
      return out({ removed: ids.length, notes: noteRows() });
    }
    fail('op: add, edit or delete');
  }
  return null;
}
