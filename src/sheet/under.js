// The sheet under a plan, one copy for every owner (0.106.0: lifted out of TAKEOFF's workspace so BUILDING can lay a sheet
// under each level beside TAKEOFF's own). An owner keeps its sheet's RECORD in its own data (TAKEOFF: `ws.data.sheet` and
// `backSheet`; BUILDING: one per level) with the same fields:
//   { asset, name, file, srcPage, srcCount, path?, originPt, ptPerFt, rotationDeg, pageBox, viewBox? }
// and hands it to a SheetUnder, which draws it (the page's region under the plan, at an elevation, with an opacity), keeps
// the PDF bytes, answers the snap index, and tells when what is drawn is the record's. Around it:
//   pickSheetFile  (dialog.js)   the file and its page and scale, asked
//   sheetPage                    one page of a set kept in the design as an asset
//   LineUpPicker + confirmLineUp Line Up: two points on the sheet and where each belongs, with the questions TAKEOFF asks
//   SNAP_COLOR                   the colour the sheet's lines show in while a tool snaps to them
//
//   const under = new SheetUnder(app, { parent: group, name: 'building-sheet', elevation: level.z, opacity: 0.6 });
//   await under.load(record, { box: planExtent, shown: true });      // 'drawn' | 'same' | 'none' | 'nodata'
//   under.snapIndex(record)   // null until the sheet's lines are read, then the index (src/sheet/snap.js)
//   under.setOpacity(0.4); under.setElevation(z); under.setShown(false); under.clear();
import { toast, ask } from '../ui/dom.js';
import { SheetUnderlay, sheetPages, sheetOnePage, sheetLines, toBase64, fromBase64 } from './underlay.js';
import { snapIndex, SNAP_COLOR } from './snap.js';
import { calOf, toPlan, lineUp, scaleWords } from './calib.js';

export { SNAP_COLOR };

/** What identifies a drawn sheet: its asset and its placement (opacity and elevation are not part of it). */
export const sheetSig = (s) => JSON.stringify([s.asset, s.originPt, s.ptPerFt, s.rotationDeg]);

export class SheetUnder {
  /**
   * @param {object} app
   * @param {object} [o]  overlay (a second sheet seen through, TAKEOFF's background sheet), parent (viewport group),
   *   name, elevation, opacity (see SheetUnderlay), words ('sheet': what the toasts call it), busy (say "Drawing the sheet…"
   *   when it takes a moment)
   */
  constructor(app, { overlay = false, parent = null, name = null, elevation = 0, opacity = null, words = 'sheet', busy = false } = {}) {
    this.app = app;
    this.words = words;
    this.busy = busy;
    this.underlay = new SheetUnderlay(app.vp, { overlay, parent, name, elevation, opacity });
    this.sig = null;      // the sheet drawn (sheetSig of its record)
    this.bytes = null;    // { key: asset, bytes } the PDF of the record, kept
    this.snap = null;     // { key, index } | { pending: key }
  }

  get loaded() { return this.underlay.loaded; }
  /** True when the sheet on screen is the record's, at its placement (a new one is drawn behind the old). */
  get drawn() { return !!this.underlay.mesh && this.underlay.key === this.sig; }

  /**
   * Draw the record's sheet (again when its placement changed or the plan grew past what was drawn). `box` = the plan's
   * extent (inches). `onDrawn()` runs once it is on screen, inside the same guard as the drawing (a failure there says
   * "could not be drawn" too). -> 'none' (no record: cleared), 'nodata' (its asset is missing: cleared), 'same' (already
   * drawn), 'drawn', 'failed'.
   */
  async load(rec, { box = null, force = false, shown = true, onDrawn = null } = {}) {
    if (!rec?.asset) { this.underlay.clear(); this.sig = null; return 'none'; }
    const sig = sheetSig(rec);
    if (!force && sig === this.sig && this.underlay.covers(box)) return 'same';
    const text = this.app.doc.asset(rec.asset);
    if (!text) { this.underlay.clear(); return 'nodata'; }
    this.sig = sig;
    // a big sheet takes a few seconds the first time (the PDF reader loads, the page is drawn): say so
    let busy = null;
    const slow = this.busy ? setTimeout(() => { busy = toast('Drawing the sheet…', 'info', 60000); }, 400) : null;
    try {
      this.bytes = this.bytes?.key === rec.asset ? this.bytes : { key: rec.asset, bytes: fromBase64(text) };
      await this.underlay.show({ bytes: this.bytes.bytes, page: 1, cal: calOf(rec), box, pageBox: rec.pageBox || null, viewBox: rec.viewBox || null, key: sig });
      this.underlay.setShown(shown);
      onDrawn?.();
      return 'drawn';
    } catch (e) {
      console.error(e);
      toast(`The ${this.words} could not be drawn: ${e.message}`, 'error', 5000);
      return 'failed';
    } finally {
      if (slow) clearTimeout(slow);
      busy?.remove();
    }
  }

  /**
   * The sheet's lines in plan inches, indexed for drawing over the sheet (snap.js): read the first time they are asked for
   * (a few seconds on a big sheet: null until then), again when the sheet or its placement changes.
   */
  snapIndex(rec) {
    const cal = calOf(rec);
    if (!rec?.asset || !cal || !this.bytes?.bytes || this.bytes.key !== rec.asset) return null;
    const key = JSON.stringify([rec.asset, cal.originPt, cal.ptPerFt, cal.rotationDeg]);
    if (this.snap?.key === key) return this.snap.index;
    if (this.snap?.pending === key) return null;
    this.snap = { pending: key };
    (this.readLines || sheetLines)(this.bytes.bytes, 1).then((lines) => {
      if (this.snap?.pending !== key) return;
      const plan = lines.map(([x1, y1, x2, y2, d]) => { const a = toPlan(cal, [x1, y1]), b = toPlan(cal, [x2, y2]); return [a[0], a[1], b[0], b[1], d]; });
      this.snap = { key, index: snapIndex(plan) };
    }).catch((e) => {
      console.error(e);
      // (0.112) only this read's own wait ends: a newer sheet's read (another key) is left going; this sheet is not read
      // again on every ask (no snapping to its lines) until it or its placement changes
      if (this.snap?.pending === key) this.snap = { key, index: null };
    });
    return null;
  }

  setShown(on) { this.underlay.setShown(on); }
  setOpacity(o) { this.underlay.setOpacity(o); }
  setElevation(z) { this.underlay.setElevation(z); }
  /** Where the pointer meets the sheet's plane: plan [x, y] inches or null. */
  planAt(x, y) { return this.underlay.planAt(x, y); }
  clear() { this.underlay.clear(); this.sig = null; }
  /** The owner goes (a level removed): the sheet is taken out of the scene. */
  dispose() {
    this.underlay.clear();
    this.underlay.group.parent?.remove(this.underlay.group);
    this.sig = null; this.bytes = null; this.snap = null;
  }
}

/**
 * One page of a PDF (its bytes, the page 1-based, `pages` when already read) kept in the design as an asset:
 * -> { pages, page, pg (the page's box, points), asset }. Throws in words when the page is not there / not said.
 */
export async function sheetPage(doc, bytes, page, pages = null) {
  pages = pages || await sheetPages(bytes);
  if (page == null) {
    if (pages.length > 1) throw new Error(`The PDF has ${pages.length} pages: say which one has the plan (page 1 to ${pages.length})`);
    page = 1;
  }
  if (!(page >= 1 && page <= pages.length)) throw new Error(`The PDF has ${pages.length} page${pages.length === 1 ? '' : 's'}: there is no page ${page}`);
  const pg = pages[page - 1];
  const one = await sheetOnePage(bytes, page);
  const asset = doc.putAsset(toBase64(one));
  return { pages, page, pg, asset };
}

// ---------------------------------------------------------------------------------------------- Line Up
/**
 * Line Up the Sheet's picks: a point on the sheet, where it belongs, a second point, where it belongs (plan inches).
 * `which` 'sheet' or 'back' (TAKEOFF's background sheet: its words). `add(p)` takes a pick; at four, `cal(was)` is the
 * placement that puts the sheet's two points where they belong (null when they are on one spot).
 */
export class LineUpPicker {
  /** `hints`: the four hints in an owner's own words (BUILDING's: a wall corner, the plan); TAKEOFF's are the default. */
  constructor(which = 'sheet', { hints = null } = {}) { this.picks = []; this.which = which === 'back' ? 'back' : 'sheet'; this.hints = hints; }
  get full() { return this.picks.length >= 4; }
  /** Picks 1 and 3 are on the sheet, 2 and 4 where they belong: the pointer's pick, the sheet's or the plan's, follows. */
  get onPlan() { return this.picks.length % 2 === 1; }
  add(p) { this.picks.push(p); return this.full; }
  hint() {
    const n = this.picks.length;
    if (this.hints) return this.hints[n];
    return this.which === 'back'
      ? ['Click a point on the background sheet: a grid line crossing, a wall corner', 'Click where that point belongs: on the takeoff\'s sheet or the takeoff', 'Click a second point on the background sheet, away from the first', 'Click where the second point belongs'][n]
      : ['Click a point on the sheet: a duct corner, a grid line crossing', 'Click where that point belongs on the takeoff', 'Click a second point on the sheet, away from the first', 'Click where the second point belongs'][n];
  }
  cal(was) {
    const [a, at, b, bt] = this.picks;
    return lineUp(was, [{ from: a, to: at }, { from: b, to: bt }]);
  }
}

/** The turn a new placement makes, -180 to 180 degrees. */
const turnOf = (cal, was) => ((cal.rotationDeg - was.rotationDeg + 540) % 360) - 180;

/**
 * The question before a Line Up that moves the sheet far (a scale far from the sheet's, or a big turn, is most often a
 * mis-click). -> true to go on. The background sheet's scale is its own, so only a big turn is asked about.
 */
export async function confirmLineUp(was, cal, { back = false } = {}) {
  const t = turnOf(cal, was), turn = Math.abs(t);
  if (back) {
    if (turn <= 15) return true;
    const r = await ask('Line up the background sheet', `This turns the background sheet ${t.toFixed(1)}° (and makes it ${scaleWords(cal.ptPerFt)}). Line it up anyway?`, [{ key: 'ok', label: 'Line Up', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (r !== 'ok') { toast('The background sheet stays where it was', 'info', 2500); return false; }
    return true;
  }
  const ratio = cal.ptPerFt / was.ptPerFt;
  if (!(ratio > 1.5 || ratio < 1 / 1.5 || turn > 15)) return true;
  const r = await ask('Line up the sheet', `This makes the sheet ${scaleWords(cal.ptPerFt)} (it is ${scaleWords(was.ptPerFt)} now)${turn > 0.05 ? ` and turns it ${t.toFixed(1)}°` : ''}. Line it up anyway?`, [{ key: 'ok', label: 'Line Up', primary: true }, { key: 'cancel', label: 'Cancel' }]);
  if (r !== 'ok') { toast('The sheet stays where it was', 'info', 2500); return false; }
  return true;
}

/** The toast after a Line Up. */
export function lineUpToast(cal, { back = false } = {}) {
  toast(`The ${back ? 'background sheet' : 'sheet'} is lined up: ${scaleWords(cal.ptPerFt)}${Math.abs(cal.rotationDeg) > 0.05 ? `, turned ${cal.rotationDeg.toFixed(1)}°` : ''}`, 'ok', 4000);
}
