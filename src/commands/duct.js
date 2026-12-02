// DUCT tab commands: one dialog for every catalog fitting. Connect it to an open duct end (sizes and connector follow the
// opening, the run stays attached when upstream fittings change) or start it at a point with a flow direction; sizes
// are parameters; connectors per opening, seam, slip/drive side, construction, gauge and material are JDuctCAM's
// takeoff fields, so the job can be cut in JDuctCAM without retyping.
import { FeatureCommand, quickRefs, inputError } from './feature.js';
import { pick } from '../view/picking.js';
import {
  FITTINGS, CONNECTORS, SEAMS, CONSTRUCTIONS, TRANSITION_PIECES, DRIVE_ON, MATERIALS, END_NAMES, fittingDefaults, gaugeTable, slipDriveText,
  connLabel,
} from '../duct/catalog.js';
import { DIRS } from '../duct/resolve.js';
import { FAB_LABEL, fabNumbersFor, fabLookup, fabText } from '../duct/fabNumbers.js';
import { parseDirection, rollToward, defaultWidthDir, axisName } from '../duct/frame.js';

const TURNS = [{ value: '0', label: 'Right (toward width)' }, { value: '90', label: 'Up (toward depth)' }, { value: '180', label: 'Left' }, { value: '270', label: 'Down' }];
const ROLLS = [{ value: '0', label: '0°' }, { value: '90', label: '90°' }, { value: '180', label: '180°' }, { value: '270', label: '270°' }];
const DIR_OPTS = Object.keys(DIRS).map((k) => ({ value: k, label: { '+X': '+X', '-X': '−X', '+Y': '+Y', '-Y': '−Y', '+Z': '+Z (up)', '-Z': '−Z (down)' }[k] }));
const opt = (list) => list.map((c) => ({ value: c.key, label: c.label }));

// ------------------------------------------------------------------ duct openings in the model
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Every duct opening of the current model with `open` = no other fitting is attached to it, and `takenBy` = the body
 * of the fitting that is (0.85.0: AI control names it, and lets a fitting being edited keep its own).
 */
export function ductEnds(app) {
  const out = [];
  for (const b of app.bodyList || []) {
    if (b.kind !== 'duct' || !b.meta?.duct?.ends) continue;
    for (const e of b.meta.duct.ends) out.push({ ...e, bodyId: b.id, open: true });
  }
  for (const e of out) {
    const tol = Math.max(1e-3, (e.w || e.dia || 1) * 1e-4);
    const on = out.find((q) => q !== e && q.bodyId !== e.bodyId && dist(q.o, e.o) < tol && dot(q.n, e.n) < -0.99);
    e.open = !e.attached && !on;
    if (on) e.takenBy = on.bodyId;
  }
  return out;
}

/** The same body (a body id may carry a "~n" suffix for its later versions). */
export const sameBody = (a, b) => !!a && !!b && String(a).split('~')[0] === String(b).split('~')[0];

/** Selection item for a duct opening. */
export const endItem = (e) => ({
  kind: 'ductEnd', bodyId: e.bodyId, end: e.id, key: `${e.bodyId}:${e.id}`, o: e.o, n: e.n, x: e.x, shape: e.shape, w: e.w, d: e.d, dia: e.dia,
  conn: e.conn, dist: 0,
});

/** The open end of a duct body nearest a point (or its last open end). */
export function nearestOpenEnd(app, bodyId, p) {
  const ends = ductEnds(app).filter((e) => e.bodyId === bodyId && e.open);
  if (!ends.length) return null;
  if (!p) return ends[ends.length > 1 ? 1 : 0];
  let best = ends[0];
  for (const e of ends) if (dist(e.o, p) < dist(best.o, p)) best = e;
  return best;
}

const sizeOfEnd = (app, e) => (e.shape === 'round' ? `${app.fmtLen(e.dia)} dia` : `${app.fmtLen(e.w)} × ${app.fmtLen(e.d)}`);

// ------------------------------------------------------------------ the command
export class DuctCmd extends FeatureCommand {
  constructor(app, def, editing) {
    super(app, def, editing);
    this.fit = editing?.fit || def.fit;
    this.fabStart = def.fabNum || null;
  }

  get title() { const d = FITTINGS[this.fit]; return (this.editing ? `EDIT ${d.label}` : d.label).toUpperCase(); }

  /** Expression text for a size field: the parameter's expression when editing, else the catalog default. */
  dimExpr(f, fl) {
    const name = f?.dims?.[fl.k];
    const p = name && this.app.doc.data.params[name];
    return p ? p.expr : fl.def;
  }

  async build(d, f) {
    const app = this.app;
    const def = FITTINGS[this.fit];
    // a tool call starts from the shop standards' defaults and leaves what the dialogs remember alone
    this.byAutomation = !!app.automationOpening;
    const o = f ? { ...fittingDefaults(this.fit), ...(f.opts || {}) } : fittingDefaults(this.fit, this.byAutomation ? {} : app.prefs);
    this.fdef = def;
    this.startOpts = o;
    // placement
    if (def.tap) {
      this.conn = d.selection('conn', 'Duct Face', { filter: new Set(['face']), prompt: 'Pick the duct face for the tap (the pick is the tap center)' });
    } else {
      this.conn = d.selection('conn', 'Connect To', {
        filter: new Set(['ductEnd', 'sketchPoint', 'vertex']), min: 0, prompt: 'Pick an open duct end, or a start point (optional)',
        describe: (items) => {
          const it = items[0];
          if (it.kind !== 'ductEnd') return 'Start point';
          const name = app.doc.bodyState(it.bodyId).name || it.bodyId;
          return `${name} · ${END_NAMES[it.end] || it.end} (${sizeOfEnd(app, it)})`;
        },
      });
      this.dir = d.dropdown('dir', 'Flow Direction', DIR_OPTS, f?.place?.dir || (this.byAutomation ? null : app.prefs.ductDir) || '+X');
    }
    // the shop's old fitting number (report / list only; picking one with a preset - a 45° gored elbow - sets that size)
    const fabs = fabNumbersFor(this.fit);
    const fab0 = f ? (f.opts?.fabNum ?? '') : (this.fabStart ?? (this.byAutomation ? '' : app.prefs.ductFab?.[this.fit]) ?? '');
    this.fab = fabs.length ? d.dropdown('fabNum', FAB_LABEL, [{ value: '', label: '—' }, ...fabs.map((r) => ({ value: String(r.num), label: fabText(r) }))],
      fabs.some((r) => String(r.num) === String(fab0)) ? String(fab0) : '') : null;
    this.roll = d.dropdown('roll', def.elbow ? 'Turn' : 'Rotate', def.elbow ? TURNS : ROLLS, String(f?.roll ?? 0));
    // sizes
    this.vals = {};
    for (const fl of def.fields) this.vals[fl.k] = d.value(fl.k, fl.label, { kind: fl.kind, expr: this.dimExpr(f, fl), hint: fl.kind !== 'count' });
    if (!f && this.fabStart) this.applyFabPreset();
    // connectors, seam, construction
    d.group('Connectors & Seam');
    this.endSel = {};
    for (const id of def.ends) this.endSel[id] = d.dropdown(`end${id.toUpperCase()}`, END_NAMES[id], opt(CONNECTORS), o[`end${id.toUpperCase()}`] || 'raw');
    if (this.endSel.a) this.flA = d.value('flangeA', 'Side A Flange Depth', { kind: 'length', expr: `${o.flangeA ?? 1} in` });
    if (this.endSel.b) this.flB = d.value('flangeB', 'Side B Flange Depth', { kind: 'length', expr: `${o.flangeB ?? 1} in` });
    this.seam = d.dropdown('seam', 'Seam', opt(SEAMS), o.seam);
    if (def.family === 'rect') this.driveOn = d.dropdown('driveOn', 'Drive On', opt(DRIVE_ON), o.driveOn || 'auto');
    if (def.construction) this.construction = d.dropdown('construction', 'Construction', opt(CONSTRUCTIONS), o.construction || 'two_L');
    if (def.pieces) this.pieces = d.dropdown('pieces', 'Pieces', opt(TRANSITION_PIECES), o.pieces || 'four_panel_pitts');
    if (def.ecc) this.ecc = d.check('ecc', 'Eccentric (flat side down)', !!o.eccentric);
    if (def.vanes) this.vanes = d.value('vanes', 'Turning Vanes (bought)', { kind: 'count', expr: String(o.vanes || 0), hint: false });
    this.sdInfo = d.info('');
    d.endGroup();
    d.group('Material & Quantity', { collapsed: !!f });
    this.material = d.dropdown('material', 'Material', MATERIALS.map((m) => ({ value: m.key, label: m.label })), o.material);
    this.gauge = d.dropdown('gauge', 'Gauge', this.gaugeOptions(o.material), String(o.gauge));
    this.qty = d.value('qty', 'Quantity', { kind: 'count', expr: String(o.qty || 1), hint: false });
    if (def.tap) this.cut = d.check('cutHost', 'Cut Opening in Duct', f ? f.cutHost !== false : true);
    d.endGroup();

    // restore / pre-pick the placement (a fitting TAKEOFF sent stays where it was put until something is picked)
    let item = null;
    this.keepFrame = f?.place?.frame || null;
    if (f?.place?.attach) {
      const e = ductEnds(app).find((q) => q.bodyId === f.place.attach.body && q.id === f.place.attach.end);
      if (e) item = endItem(e);
    } else if (f?.place?.face) {
      item = { ...f.place.face, kind: 'face', bodyId: f.place.face.body, p: f.place.p };
    } else if (f?.place?.point?.kind === 'sketchPoint') {
      item = { kind: 'sketchPoint', sketch: f.place.point.sketch, id: f.place.point.id, key: `${f.place.point.sketch}:${f.place.point.id}` };
    } else if (f?.place?.point?.p) {
      item = { kind: 'vertex', p: f.place.point.p, key: `v:${f.place.point.p.join(',')}` };
    } else if (!f && !def.tap) {
      item = this.prePick();
    }
    if (item) {
      this.conn.items = [item];
      this.conn.render();
      if (!f && item.kind === 'ductEnd') this.matchEnd(item);
    }
    d.onChange((id) => this.onField(id));
    this.sync();
  }

  /** New fitting with nothing picked: the selected duct's open end, else the open end of the fitting placed last. */
  prePick() {
    const app = this.app;
    const sel = app.selection.find((s) => s.bodyId && (app.bodyList || []).some((b) => b.id === s.bodyId && b.kind === 'duct'));
    if (sel) { const e = nearestOpenEnd(app, sel.bodyId, sel.p || null); if (e) return endItem(e); }
    const last = app.lastDuctEnd;
    if (last) {
      const e = ductEnds(app).find((q) => q.bodyId === last.bodyId && q.id === last.end && q.open);
      if (e) return endItem(e);
    }
    return null;
  }

  gaugeOptions(material) { return gaugeTable(material).map(([g, t]) => ({ value: String(g), label: `${g} ga (${t.toFixed(4)}")` })); }

  /** Sizes (and Side A connector) follow the picked opening; a Turn of 90/270 lays the fitting's width on its depth. */
  matchEnd(it) {
    if (!it || it.kind !== 'ductEnd') return;
    const app = this.app;
    const roll = Number(this.roll.value) || 0;
    const swap = roll === 90 || roll === 270;
    const set = (k, x) => { const inp = this.vals[k]; if (inp && Number.isFinite(x)) inp.setExpr(app.fmtLen(x)); };
    const fit = this.fit;
    if (it.shape === 'rect') {
      const w = swap ? it.d : it.w, dd = swap ? it.w : it.d;
      if (fit === 'boot') { set('D1', w); set('W1', dd); } else if (this.vals.W && this.vals.D) { set('W', w); set('D', dd); }
    } else if (it.shape === 'round') {
      if (['roundTee', 'lateral', 'roundCross'].includes(fit)) set('dia2', it.dia); else if (this.vals.dia) set('dia', it.dia);
    }
    if (this.endSel.a && it.conn && CONNECTORS.some((c) => c.key === it.conn)) this.endSel.a.value = it.conn;
  }

  /** The catalog's sizes and Side A connector (an AI-control start point, 0.85.0). */
  catalogSizes() {
    for (const fl of this.fdef.fields) this.vals[fl.k]?.setExpr(fl.def);
    if (this.endSel.a && this.startOpts?.endA) this.endSel.a.value = this.startOpts.endA;
  }

  /** Side A's shape: round for the round family and the round branches, else rect. */
  get shapeA() { return this.fdef.family === 'round' || ['roundTee', 'lateral', 'roundCross'].includes(this.fit) ? 'round' : 'rect'; }

  /**
   * AI control (0.85.0): Toward, the way an elbow turns or a tee's / lateral's / cross's branch leaves, in world words.
   * Applied after Connect To (its opening's frame decides the roll) and before the sizes.
   */
  automationInputs() {
    const def = this.fdef || FITTINGS[this.fit];
    if (!def.elbow && !def.ends.includes('c')) return [];
    const what = def.elbow ? 'the elbow turns' : 'the branch leaves';
    return [{
      id: 'toward', label: 'Toward', type: 'text', value: '', afterSelections: true,
      hint: `Which way ${what}: "+X", "-X", "+Y", "-Y", "+Z", "-Z", "up" or "down". Sets ${def.elbow ? 'Turn' : 'Rotate'} (roll) from the opening it connects to; give this or roll, not both`,
      apply: (v) => this.setToward(v),
    }];
  }

  setToward(v) {
    const want = parseDirection(v);
    if (!want) throw inputError(`Toward (toward): "${v}" is not a direction: give +X, -X, +Y, -Y, +Z, -Z, up or down`);
    const it = this.conn.items[0];
    let n, x;
    if (it?.kind === 'ductEnd') { n = it.n; x = it.x; } else { n = DIRS[this.dir?.value] || DIRS['+X']; x = defaultWidthDir(n); }
    const r = rollToward(n, x, want);
    const said = (d) => { const a = axisName(d); return typeof a === 'string' ? a : `[${a.join(', ')}]`; };
    if (r.roll === null) {
      const can = [0, 90, 180, 270].map((k) => `${said(r.dirs[k])} (roll ${k})`).join(', ');
      throw inputError(`Toward (toward): from ${it?.kind === 'ductEnd' ? 'an opening facing' : 'a start heading'} ${said(n)}, this ${this.fdef.label} ${this.fdef.elbow ? 'turns' : 'branches'} toward ${can}: "${v}" is none of them`);
    }
    this.roll.value = String(r.roll);
    this.dlg._changed('roll');
  }

  /** AI control refuses (0.85.0) a fitting with nowhere to go, and a rect fitting on a round opening or round on rect. */
  problem() {
    if (!this.byAutomation || this.editing) return null;
    const it = this.conn?.items?.[0];
    if (!it && !this.fdef.tap && !this.keepFrame) {
      return 'Connect To (conn): say where it goes: an opening {"body": "<fitting>", "end": "b"} (the body name add_feature returned), or a start point {"point": [x, y, z]} with dir and its sizes';
    }
    if (it?.kind === 'ductEnd' && it.shape && it.shape !== this.shapeA) {
      return it.shape === 'round'
        ? `Connect To (conn): that opening is round and Side A of a ${this.fdef.label} is rect. On round openings use round fittings (duct.roundStraight, duct.goreElbow, duct.reducer, duct.roundTee, duct.lateral, duct.roundCross, duct.roundCap)`
        : `Connect To (conn): that opening is rect and Side A of a ${this.fdef.label} is round. Rect to round is duct.sqToRound`;
    }
    return null;
  }

  /** A number whose fitting has a preset size (309 = 45° gored elbow) sets it. */
  applyFabPreset() {
    const r = this.fab && fabLookup(this.fab.value);
    for (const [k, expr] of Object.entries(r?.set || {})) this.vals[k]?.setExpr(expr);
  }

  onField(id) {
    if (id === 'fabNum') this.applyFabPreset();
    if (id === 'conn') {
      const it = this.conn.items[0];
      // AI control (0.85.0): a new fitting started at a point takes the catalog's sizes, not the ones the opening
      // pre-picked when the dialog opened (the fitting placed last) - a person sees and types them, a tool call can't
      if (it && it.kind !== 'ductEnd' && this.byAutomation && !this.editing) this.catalogSizes();
      else this.matchEnd(it);
    }
    if (id === 'roll' && this.conn.items[0]?.kind === 'ductEnd') this.matchEnd(this.conn.items[0]);
    if (id === 'material') {
      const cur = this.gauge.value;
      const opts = this.gaugeOptions(this.material.value);
      this.gauge.el.innerHTML = '';
      for (const o of opts) this.gauge.el.append(Object.assign(document.createElement('option'), { value: o.value, textContent: o.label }));
      this.gauge.value = opts.some((o) => o.value === cur) ? cur : (opts.find((o) => o.value === '24') || opts[0]).value;
    }
    this.sync();
  }

  /** Show what applies and the slip / drive wording. */
  sync() {
    const d = this.dlg;
    const it = this.conn.items[0];
    if (this.dir) d.show('dir', !(this.keepFrame && !it) && (!it || it.kind !== 'ductEnd'));
    if (this.flA) d.show('flangeA', ['flange_out', 'flange_in'].includes(this.endSel.a.value));
    if (this.flB) d.show('flangeB', ['flange_out', 'flange_in'].includes(this.endSel.b.value));
    let text = '';
    try {
      const v = this.valuesNow();
      if (v) {
        const sd = slipDriveText(this.fit, v, this.optsNow());
        if (sd) text = sd.text;
      }
    } catch { /* incomplete input */ }
    if (it?.kind === 'ductEnd') {
      const shapeA = this.shapeA;
      if (it.shape !== shapeA) text = `${text ? `${text} · ` : ''}Note: the opening is ${it.shape}, Side A of this fitting is ${shapeA}.`;
      else text = `${text ? `${text} · ` : ''}Connects to a ${connLabel(it.conn)} opening.`;
    }
    this.sdInfo.textContent = text;
    this.sdInfo.style.display = text ? '' : 'none';
  }

  valuesNow() {
    const v = {};
    for (const [k, inp] of Object.entries(this.vals)) { if (!inp.ok) return null; v[k] = inp.value; }
    return v;
  }

  optsNow() {
    const o = { gauge: this.gauge.value, material: this.material.value, seam: this.seam.value, qty: this.qty.ok ? Math.max(1, Math.round(this.qty.value)) : 1 };
    for (const [id, sel] of Object.entries(this.endSel)) o[`end${id.toUpperCase()}`] = sel.value;
    if (this.flA?.ok) o.flangeA = this.flA.value;
    if (this.flB?.ok) o.flangeB = this.flB.value;
    if (this.driveOn) o.driveOn = this.driveOn.value;
    if (this.construction) o.construction = this.construction.value;
    if (this.pieces) o.pieces = this.pieces.value;
    if (this.ecc) o.eccentric = this.ecc.value;
    if (this.vanes?.ok) o.vanes = Math.max(0, Math.round(this.vanes.value));
    if (this.fab?.value) o.fabNum = Number(this.fab.value);
    return o;
  }

  placeQuick() {
    const it = this.conn.items[0];
    const dir = this.dir?.value || '+X';
    if (!it && this.keepFrame) return { frame: this.keepFrame };
    if (!it) return { dir };
    if (it.kind === 'ductEnd') return { attach: { body: it.bodyId, end: it.end } };
    if (it.kind === 'face') return { face: quickRefs([it])[0], p: it.p };
    if (it.kind === 'sketchPoint') return { point: { kind: 'sketchPoint', sketch: it.sketch, id: it.id }, dir };
    if (it.p) return { point: { p: it.p }, dir };
    return { dir };
  }

  // ---------------------------------------------------------------- picking
  pickWith(filter, x, y) {
    if (filter.has('ductEnd')) {
      const hit = pick(this.app.vp, x, y, new Set(['body']));
      if (hit?.bodyId && (this.app.bodyList || []).some((b) => b.id === hit.bodyId && b.kind === 'duct')) {
        const e = nearestOpenEnd(this.app, hit.bodyId, hit.p);
        if (e && e.bodyId !== this.editing?.id) return endItem(e);
      }
      const rest = new Set([...filter].filter((k) => k !== 'ductEnd'));
      return rest.size ? super.pickWith(rest, x, y) : null;
    }
    return super.pickWith(filter, x, y);
  }
  acceptPick(sel, it) {
    if (sel.id === 'conn' && this.fdef.tap) return it.kind === 'face' && (!it.faceType || it.faceType === 'PLANE');
    return true;
  }

  // ---------------------------------------------------------------- preview / commit
  docForm() {
    if (this.fdef.tap && !this.conn.items.length) return null;
    const v = this.valuesNow();
    if (!v) return null;
    return {
      id: this.editing?.id || '__preview', type: 'duct', fit: this.fit, dims: v, opts: this.optsNow(), place: this.placeQuick(),
      roll: Number(this.roll.value) || 0, cutHost: this.cut ? this.cut.value : true,
    };
  }

  async fill(f, doc) {
    const def = this.fdef;
    f.fit = this.fit;
    f.dims = f.dims || {};
    for (const fl of def.fields) {
      const inp = this.vals[fl.k];
      const existing = f.dims[fl.k];
      if (existing && doc.data.params[existing]) doc.setParamExpr(existing, inp.expr);
      else f.dims[fl.k] = doc.newParam(inp.expr, fl.kind === 'count' ? 'count' : fl.kind, f.id, `${def.short} ${fl.label}`);
    }
    f.opts = this.optsNow();
    const place = this.placeQuick();
    if (place.face) {
      const [ref] = await this.refs([this.conn.items[0]]);
      place.face = { kind: 'face', body: ref.body || ref.bodyId, sig: ref.sig, index: ref.index };
    }
    f.place = place;
    f.roll = Number(this.roll.value) || 0;
    if (def.tap) f.cutHost = this.cut.value;
    // remember the shop's choices for the next fitting of this family (not from a tool call)
    if (this.byAutomation) return;
    const p = this.app.prefs;
    p.ductLast = { ...(p.ductLast || {}) };
    p.ductLast[def.family] = { gauge: f.opts.gauge, material: f.opts.material, seam: def.seam ? undefined : f.opts.seam, endA: f.opts.endA, endB: f.opts.endB };
    if (this.dir) p.ductDir = this.dir.value;
    if (this.fab) p.ductFab = { ...(p.ductFab || {}), [this.fit]: this.fab.value };
    this.app.savePrefs();
  }

  afterAdd(f) {
    // the next fitting connects to this one's outlet unless something else is picked
    const outlet = FITTINGS[f.fit].ends.includes('b') ? 'b' : null;
    this.app.lastDuctEnd = outlet ? { bodyId: f.id, end: outlet } : null;
  }
}
