// BUILDING's sheet under a level's plan (0.106.0, part B6): a page of the architect's drawings lies under a level's plan, lined up
// with two clicks, so the walls are traced over it. One sheet a level, kept in the design:
//
//   doc.data.building.sheets = { <levelId>: { asset, name, file, srcPage, srcCount, path?, originPt, ptPerFt, rotationDeg, pageBox,
//                                             opacity } }
//   the record is src/sheet/'s (the same fields TAKEOFF keeps for its sheet) + `opacity` (0.1 to 1, 0.6 to start); its asset is the
//   one-page PDF as a document asset (Doc.usedAssets() carries it into the file). Adding, changing, lining up, removing a sheet
//   and its opacity are one undo step each; Show is a view setting (this session, no undo step), as TAKEOFF's.
//
//   ws.sheets  (LevelSheets)   the sheet on screen: drawn as a plane under the plan's lines (SheetUnder, at the level's cut less
//                              SHEET_BELOW_CUT_IN), only in that level's plan; the Wall tool's "sheet line" snap hangs on
//                              ws.tools.providers
//   openSheet / lineUp / toggleSheet / sheetSettings / removeSheet (ws)   the SHEET group's commands (ui.js)
import * as THREE from 'three';
import { h, toast, showMenu } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { sliderRow } from '../ui/sliderrow.js';
import { SheetUnder, sheetPage, LineUpPicker, confirmLineUp, lineUpToast } from '../sheet/under.js';
import { pickSheetFile } from '../sheet/dialog.js';
import { calOf, toPlan, scaleWords } from '../sheet/calib.js';
import { SAY } from './drawtools.js';
import { snapPoint } from './snaps.js';
import { wallSnap, sheetPoint, SHEET_WORD } from './sheetsnap.js';
import { MM_PER_IN } from './read.js';

export const SHEET_OPACITY = 0.6;       // how see-through a new sheet is (TAKEOFF's background sheet's 0.6)
export const SHEET_OPACITY_MIN = 0.1;   // the slider stops here: a sheet cannot be lost by sliding it away
export const SHEET_BELOW_CUT_IN = 0.4;  // the sheet lies this far under the cut: under the poche and the lines (0.2 under it)
export const NEED_SHEET = 'Open a sheet first (DRAW > SHEET > Open Sheet)';
const LINE_UP_HINTS = ['Click a point on the sheet: a wall corner, a grid line crossing', 'Click where that point belongs on the plan', 'Click a second point on the sheet, away from the first', 'Click where the second point belongs'];
const OPEN_HINT = 'Pick the page with this level\'s plan. One page is kept with the design; if it does not sit right under the walls, SHEET > Line Up the Sheet puts two of its points where they belong.';
const isAbsPath = (p) => typeof p === 'string' && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(p);
const pct = (v) => String(Math.round(v * 100));   // the slider rows' box is a bare number (a percent here)
const clamp = (v) => Math.min(1, Math.max(SHEET_OPACITY_MIN, v));

/** The sheets a building keeps that still belong to one of its levels (Read Again: the file's levels keep their ids). */
export function sheetsKept(sheets, building) {
  if (!sheets) return undefined;
  const ids = new Set((building?.levels || []).map((l) => l.id));
  const out = {};
  for (const [id, rec] of Object.entries(sheets)) if (ids.has(id)) out[id] = rec;
  return Object.keys(out).length ? out : undefined;
}

/** The sheet's record for a page just picked: the page centred under the plan (`mid`, inches) at the scale; keeps `old`'s placement
 *  when the new page is the same size (another page of the same set: its title block sits where it did). Pure. */
export function sheetRecord({ asset, file, path = '', page, count, pg, ptPerFt, mid = [0, 0], old = null }) {
  const pageBox = [pg.x0, pg.y0, pg.x0 + pg.w, pg.y0 + pg.h];
  const sameSize = old?.pageBox && Math.abs((old.pageBox[2] - old.pageBox[0]) - pg.w) < 0.5 && Math.abs((old.pageBox[3] - old.pageBox[1]) - pg.h) < 0.5;
  const keep = sameSize && calOf(old);
  const ppf = keep ? keep.ptPerFt : ptPerFt > 0 ? ptPerFt : 9;
  const originPt = keep ? keep.originPt.slice() : [pg.x0 + pg.w / 2 - (mid[0] / 12) * ppf, pg.y0 + pg.h / 2 - (mid[1] / 12) * ppf];
  return {
    asset, name: (file || 'Sheet').replace(/\.pdf$/i, '') + (count > 1 ? ` p${page}` : ''), file, srcPage: page, srcCount: count,
    ...(isAbsPath(path) ? { path } : {}), originPt, ptPerFt: ppf, rotationDeg: keep ? keep.rotationDeg : 0, pageBox, opacity: old?.opacity ?? SHEET_OPACITY,
  };
}

export class LevelSheets {
  constructor(ws) {
    this.ws = ws;
    this.under = null;          // the one SheetUnder: the shown level's sheet
    this.drawnLevel = null;     // the level it was last asked to draw for
    this.shown = true;          // Show: a view setting of this session
    this.seq = 0;
    this.pending = null;
    ws.tools.providers.push((p, tol, ctx) => this.snap(p, tol, ctx));
  }

  get app() { return this.ws.app; }
  /** The record of a level's sheet (the design's), else null. */
  record(levelId = this.ws.levelInfo()?.id) { return (levelId && this.ws.data?.sheets?.[levelId]) || null; }
  /** The sheet on the level shown, for the ribbon's menu and the browser: the record and whether it shows. */
  current() { const rec = this.record(); return rec ? { ...rec, shown: this.shown } : null; }
  /** The level's cut, less a little: where the plane lies (inches from the plan's zero). */
  elevation() { const lv = this.ws.levelInfo(); return lv ? lv.z + this.ws.cutMm / MM_PER_IN - SHEET_BELOW_CUT_IN : 0; }
  /** The plan's extent as the sheet wants it ({ min: [x, y], max: [x, y] } inches), null when nothing is there. */
  planBox() {
    const b = this.ws.extent();
    if (!b || b.isEmpty() || ![b.min.x, b.min.y, b.max.x, b.max.y].every(Number.isFinite)) return null;
    return { min: [b.min.x, b.min.y], max: [b.max.x, b.max.y] };
  }
  /** Is the sheet of the level shown on screen now (a plan, a sheet, Show on)? */
  get onScreen() { const ws = this.ws; return !!(ws.active && ws.mode === 'plan' && this.shown && this.record()); }

  /** What is on screen follows the design: the level's sheet drawn (again when it changed) in the plan, else put away. */
  sync() {
    const run = this._sync();
    this.pending = run;
    return run;
  }
  async settled() { while (this.pending) { const p = this.pending; await p.catch(() => {}); if (this.pending === p) break; } }
  async _sync() {
    const ws = this.ws, my = ++this.seq;
    const lv = ws.levelInfo();
    const rec = lv && ws.cur ? this.record(lv.id) : null;
    if (!rec) { this.under?.clear(); this.drawnLevel = null; ws.vp.requestRender(); return 'none'; }
    if (!(ws.active && ws.mode === 'plan' && this.shown)) { this.under?.setShown(false); ws.vp.requestRender(); return 'hidden'; }
    const under = (this.under ||= new SheetUnder(this.app, { parent: ws.vp.groups.building, name: 'building-sheet', elevation: this.elevation(), opacity: rec.opacity ?? SHEET_OPACITY, busy: true }));
    under.setElevation(this.elevation());
    under.setOpacity(clamp(rec.opacity ?? SHEET_OPACITY));
    if (this.drawnLevel !== lv.id) under.setShown(false);   // another level's sheet is not shown while this one is drawn
    this.drawnLevel = lv.id;
    const r = await under.load(rec, { box: this.planBox(), shown: false });
    // (a later call may have found the sheet 'same' while this one still drew it: whoever finishes last puts it as the screen says)
    under.setShown(this.onScreen);
    if (my === this.seq) {
      if (r === 'drawn' || r === 'same') under.snapIndex(rec);   // the sheet's lines are read now (a few seconds on a big one)
      if (r === 'drawn') this.app.browser?.render();
    }
    ws.vp.requestRender();
    return r;
  }

  setShown(on) {
    this.shown = !!on;
    if (this.shown) this.sync(); else this.under?.setShown(false);
    this.ws.vp.requestRender();
    this.app.browser?.render();
    this.app.refreshToolbarState?.();
  }
  /** The slider's live look (no undo step): the opacity the design has until it is changed. */
  preview(o) { this.under?.setOpacity(clamp(o)); this.ws.vp.requestRender(); }

  // ───────────── what the Wall tool snaps to ─────────────
  /** The sheet as the BUILDING picture draws it: { canvas, corners (plan inches), opacity } when this level's sheet is drawn and shown, else null. */
  forPicture(levelId) {
    const u = this.under?.underlay, rec = this.record(levelId);
    if (!u?.mesh || !u.region || !this.under.drawn || !rec || !this.onScreen || this.drawnLevel !== levelId || !u.mesh.material?.map?.image) return null;
    const [x0, y0, x1, y1] = u.region;
    return { canvas: u.mesh.material.map.image, corners: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => toPlan(calOf(rec), p)), opacity: u.opacity };
  }

  /** The tool host's snap provider: the sheet's lines under the pointer, on the level the sheet is drawn for. */
  snap(p, tol, ctx) {
    const under = this.under, rec = this.record();
    if (!under || !rec || !this.onScreen || !under.drawn || ctx?.levelId !== this.drawnLevel) return null;
    const idx = under.snapIndex(rec);
    const r = idx ? wallSnap(idx, p, tol) : null;
    return r ? { p: r.p, kind: 'sheet', word: SHEET_WORD, feature: { edges: r.edges } } : null;
  }

  // ───────────── a sheet put under a level ─────────────
  /** A page picked (pickSheetFile's answer): kept in the design as the level's sheet, one undo step. */
  async put(levelId, got) {
    const ws = this.ws, old = this.record(levelId);
    const kept = await sheetPage(this.app.doc, got.file.bytes, got.choice.page, got.pages);
    const box = this.planBox();
    const mid = box ? [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2] : [0, 0];
    const rec = sheetRecord({ asset: kept.asset, file: got.file.name, path: got.file.path || '', page: kept.page, count: kept.pages.length, pg: kept.pg, ptPerFt: got.choice.ptPerFt, mid, old });
    this.shown = true;
    ws.edit('Open sheet', (d) => { (d.sheets ||= {})[levelId] = rec; });
    await this.settled();
    // nothing drawn on the level yet: the view shows the page (the walls then have it to be traced from)
    if (!box && this.under?.drawn) {
      const r = Math.max(60, Math.hypot(kept.pg.w, kept.pg.h) / 2 / rec.ptPerFt * 12 * 0.5);
      ws.vp.nav.fitSphere(new THREE.Vector3(mid[0], mid[1], ws.levelInfo()?.z ?? 0), r);
      ws.vp.requestRender();
    }
    return true;
  }

  // ───────────── Line Up the Sheet ─────────────
  /** Two points on the sheet and where each belongs on the plan: a tool on the host (the pointer, snaps and hint are the host's). */
  startLineUp(levelId) {
    const ws = this.ws, T = ws.tools;
    T.end();
    if (!this.shown) this.setShown(true);
    const picker = new LineUpPicker('sheet', { hints: LINE_UP_HINTS });
    let done = false;
    const rec = () => this.record(levelId);
    const tolOf = (raw) => T.vp.nav.worldPerPixel(new THREE.Vector3(raw[0], raw[1], T.z)) * 8;
    const tool = {
      id: 'lineUp', pts: [], stage: 0, cur: null,
      // (a plan pick's snap words lead the hint, as the drawing tools' do; the sheet's own hints have their colon already)
      hint: (c) => (picker.onPlan && c?.word && c.word !== 'here' ? `${c.word[0].toUpperCase()}${c.word.slice(1)}: ${picker.hint().replace(/^Click\b/, 'click')}` : picker.hint()),
      // picks 1 and 3 are on the sheet: its own corners and lines (never the building's); 2 and 4 are on the plan: the walls' ends,
      // faces and the grid (never the sheet's lines)
      adjust: (s) => {
        const raw = s.raw || s.p;
        if (s.kind === 'free') return { ...s, feature: null };
        const tol = tolOf(raw);
        if (!picker.onPlan) {
          const idx = this.under?.snapIndex(rec()), r = idx ? sheetPoint(idx, raw, tol) : null;
          return r ? { raw, p: r.p, kind: 'sheet', word: SHEET_WORD, feature: { edges: r.edges } } : { raw, p: raw, kind: 'free', word: 'here', feature: null };
        }
        return s.kind === 'sheet' ? { ...snapPoint({ ...T.sctx(tol), providers: [] }, raw), raw } : s;
      },
      paint: (draw, c) => {
        const at = (p) => [p[0], p[1], T.z];
        const P = picker.picks;
        P.forEach((p) => draw.mark(at(p)));
        for (let i = 0; i + 1 < P.length; i += 2) draw.line([at(P[i]), at(P[i + 1])], { marks: false });
        if (P.length % 2 === 1) draw.line([at(P[P.length - 1]), at(c.p)], { marks: false });
        draw.mark(at(c.p));
      },
      click: async (c) => {
        if (!rec()) { done = true; T.end(); return; }
        if (!picker.add(c.p.slice())) { if (tool.snap) T.setCur(tool.snap); T.refreshTool(); return; }
        const was = calOf(rec());
        const cal = picker.cal(was);
        done = true;
        T.end();
        if (!cal) { toast('The two points are on one spot: pick two points apart', 'info', 2500); return; }
        if (!await confirmLineUp(was, cal)) return;
        if (!rec()) return;
        ws.edit('Line up the sheet', (d) => { Object.assign(d.sheets[levelId], cal); });
        await this.settled();
        lineUpToast(cal);
      },
      onEnd: () => { if (!done) toast('Line up cancelled', 'info', 2000); },
    };
    T.tool = tool;
    T.vp.dom.style.cursor = 'crosshair';
    T.say();
    T.vp.dom.focus?.();
  }

  // ───────────── the browser ─────────────
  /** A right-click on the Sheets folder (lv null) or a level's sheet row. */
  menu(e, lv) {
    const run = (id) => () => this.app.runCommand(id);
    const items = [{ label: 'Open Sheet…', icon: 'tk-sheet', action: run('building.openSheet') }];
    if (lv) items.push({ label: 'Line Up the Sheet', icon: 'tk-align', action: () => { this.ws.showPlan(lv.id); this.app.runCommand('building.lineUp'); } }, { label: this.shown ? 'Hide' : 'Show', icon: 'bd-sheet-show', action: () => this.setShown(!this.shown) }, { label: 'Sheet Settings…', icon: 'sliders', action: () => { this.ws.showPlan(lv.id); this.app.runCommand('building.sheetSettings'); } }, { sep: true }, { label: 'Remove Sheet', icon: 'delete', action: () => { this.ws.showPlan(lv.id); this.app.runCommand('building.removeSheet'); } });
    else items.push({ label: 'Line Up the Sheet', icon: 'tk-align', action: run('building.lineUp'), disabled: !this.record() });
    showMenu(items, { x: e.clientX, y: e.clientY });
  }

  /** The Sheets folder: a row for each level that has a sheet (an eye for Show), else a row that says there is none. */
  browserRows(B, levels) {
    const ws = this.ws;
    const have = levels.filter((l) => this.record(l.id));
    B.open.bdSheets ??= true;
    const menu = (lv) => (e) => this.menu(e, lv);
    B.row({ depth: 1, key: 'bdSheets', label: 'Sheets', icon: 'folder', onMenu: menu(null) });
    if (!B.open.bdSheets) return;
    if (!have.length) { B.row({ depth: 2, label: 'No sheet', icon: 'dw-sheet', onMenu: menu(null) }); return; }
    for (const lv of have) {
      const rec = this.record(lv.id), mine = ws.level === lv.id || (!ws.level && levels[0]?.id === lv.id);
      const r = B.row({
        depth: 2, label: `${lv.name}: ${rec.name}`, icon: 'dw-sheet', badge: scaleWords(rec.ptPerFt), vis: this.shown, onVis: (v) => this.setShown(v),
        onDbl: () => ws.showPlan(lv.id), onMenu: menu(lv),
      });
      r.title = `${lv.name}: ${rec.name}, ${scaleWords(rec.ptPerFt)}, ${rec.file} ${rec.srcCount > 1 ? `page ${rec.srcPage}` : ''}`.trim();
      if (ws.mode === 'plan' && mine) r.classList.add('selected');
    }
  }
}

// ═════════════════════════════════════ the SHEET group's commands ═════════════════════════════════════
const hasLevel = (ws) => !!(ws.data && ws.levelInfo());
/** The level the sheet commands act on (the plan shown, else the first level), the plan shown: -> { lv, rec } or null with the words said. */
function onLevel(ws, { needSheet = false } = {}) {
  if (!hasLevel(ws)) { toast(SAY.needBuilding, 'info', 3000); return null; }
  const lv = ws.levelInfo(), rec = ws.sheets.record(lv.id);
  if (needSheet && !rec) { toast(NEED_SHEET, 'info', 3000); return null; }
  return { lv, rec };
}

/** SHEET > Open Sheet…: a page of a PDF under this level's plan (replacing this level's sheet, if it has one). */
export async function openSheet(ws) {
  const at = onLevel(ws);
  if (!at) return false;
  ws.tools.end();
  if (ws.mode !== 'plan') ws.showPlan(at.lv.id);
  const got = await pickSheetFile({
    fmt: ws.fmt.short,
    dialog: (set) => ({ page: set.pages.length === 1 ? 1 : null, ptPerFt: null, scaleAt: at.rec?.ptPerFt || null, hint: OPEN_HINT }),
  });
  if (!got) return false;
  return ws.sheets.put(at.lv.id, got);
}

/** SHEET > Line Up the Sheet: click two points on the sheet and where each belongs on the plan. */
export function lineUp(ws) {
  const at = onLevel(ws, { needSheet: true });
  if (!at) return false;
  if (ws.mode !== 'plan') ws.showPlan(at.lv.id);
  ws.sheets.startLineUp(at.lv.id);
  return true;
}

/** SHEET > Sheet (Show): the sheet under this level's plan seen or put away (this session; no undo step). */
export function toggleSheet(ws) {
  const at = onLevel(ws, { needSheet: true });
  if (!at) return false;
  ws.sheets.setShown(!ws.sheets.shown);
  return true;
}

/** SHEET > Remove Sheet: the level's sheet taken out (Undo brings it back). */
export function removeSheet(ws) {
  const at = onLevel(ws, { needSheet: true });
  if (!at) return false;
  ws.edit('Remove sheet', (d) => { delete d.sheets[at.lv.id]; if (!Object.keys(d.sheets).length) delete d.sheets; });
  return true;
}

/** SHEET > Sheet Settings…: the page (Change), Show and Opacity, as a command dialog; the opacity shows live, OK keeps it as one undo step. */
export function sheetSettings(ws) {
  const at = onLevel(ws, { needSheet: true });
  if (!at) return false;
  const S = ws.sheets, levelId = at.lv.id;
  const was = { opacity: clamp(at.rec.opacity ?? SHEET_OPACITY), shown: S.shown };
  let value = was.opacity;
  const pageName = h('span', { class: 'tk-file', style: { flex: '1 1 auto', minWidth: '0' } }, at.rec.name);
  const dlg = new CommandDialog(ws.app, {
    title: 'SHEET', icon: 'sliders',
    onOK: () => {
      const keep = clamp(value);
      if (ws.sheets.record(levelId) && Math.abs(keep - clamp(ws.sheets.record(levelId).opacity ?? SHEET_OPACITY)) > 1e-9) ws.edit('Sheet opacity', (d) => { if (d.sheets?.[levelId]) d.sheets[levelId].opacity = keep; });
      return true;
    },
    onCancel: () => { S.preview(was.opacity); if (S.shown !== was.shown) S.setShown(was.shown); },
  });
  const change = h('button', { class: 'btn small', onclick: async () => { if (await openSheet(ws)) pageName.textContent = ws.sheets.record(levelId)?.name || ''; } }, 'Change');
  dlg.custom(h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, pageName, change), 'Page');
  dlg.check('show', 'Show', S.shown, { onChange: (i) => S.setShown(i.value) });
  const set = (v, box, range) => { value = clamp(v); S.preview(value); if (box) box.value = pct(value); if (range) range.value = String(value); };
  const { el, range, box } = sliderRow({
    label: 'Opacity', min: SHEET_OPACITY_MIN, max: 1, step: 0.05,
    on: {
      slide: (r, b) => set(+r.value, b, null),
      boxChange: (b, r) => { const v = parseFloat(String(b.value).replace('%', '')) / 100; if (!(v >= SHEET_OPACITY_MIN && v <= 1)) { b.classList.add('bad'); return; } b.classList.remove('bad'); set(v, b, r); },
      boxKeydown: (e, b) => { if (e.key === 'Enter') b.blur(); },
    },
  });
  range.value = String(value);
  box.value = pct(value);
  dlg.custom(el, 'Opacity');
  dlg.info(`The sheet lies under ${at.lv.name}'s plan only. Line Up the Sheet puts it onto the walls.`);
  dlg.refresh();
  return true;
}
