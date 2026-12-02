// (0.113.0 c115d) The DRAWING workspace's shop drawing commands: Auxiliary, Break, Crop and Exploded views; Tolerance on
// dimensions; Feature Control Frame, Datum Identifier, Surface Texture, Edge Symbol and Weld Symbol; Hole and Thread Note,
// Chamfer Note and Hole Table; fields in text. Each places with a command dialog open (a preview follows the pointer),
// one undo step on OK, and edits through Edit (double-click / right-click) the same dialog.
import { h, toast, modal } from '../ui/dom.js';
import { EditRows } from './editform.js'; // 0.115.0 m115: the EDIT windows of symbols and hole tables
import { CommandDialog } from '../ui/dialog.js';
import { did, ORIENTS, scaleList, formatScale, fitScale, viewCenter, scaleOf, measureDim, anchorPoints } from './model.js';
import { tableSize } from './render.js';
import { SYMBOLS, symbolOut, primsSVG, holeNoteLines, linesText, chamferSizes, isSym } from './shopsyms.js';
import { FIELDS_OF, setSymFields, tolFields, datumClash } from './symops.js';
import { TOL_KINDS, TOL_PLACES, FIT_SHOWS, fitChoices, decText } from './tolerance.js';
import { auxSide, auxSlide, BREAK_STYLES, BREAK_GAP, cropOutline, cleanBreaks } from './viewmods.js';
import { designHoles, viewHoles, holeAt } from './holes.js';
import { threadNotes } from '../view/threadlook.js';
import { holeTableRows, HOLE_COLUMNS, chamferText } from './symsheet.js';
import { FIELDS } from './fields.js';
import { bodiesFrom } from './layoutops.js'; // 0.118.0 c118v
import { dcmd, inDrawing } from './dcmd.js'; // the drawing commands' one maker (commands.js uses it too)

const ws = (app) => app.drawingWs;
const f4 = (v) => String(Math.round(v * 1e4) / 1e4);
const MODEL = (v) => v.type === 'base' || v.type === 'projected' || v.type === 'section' || v.type === 'aux';
const TITLES = { fcf: ['FEATURE CONTROL FRAME', 'dw-fcf', 'Feature control frame'], datum: ['DATUM IDENTIFIER', 'dw-datum', 'Datum identifier'], surface: ['SURFACE TEXTURE', 'dw-surface', 'Surface texture'], edge: ['EDGE SYMBOL', 'dw-edge-symbol', 'Edge symbol'], weld: ['WELD SYMBOL', 'dw-weld', 'Weld symbol'], holenote: ['HOLE AND THREAD NOTE', 'dw-hole-note', 'Hole and thread note'], chamfer: ['CHAMFER NOTE', 'dw-chamfer-note', 'Chamfer note'] };
const ACCENT = '#1f7ac0';

/** The view picked (or the one clicked next): resolves the view or null. */
function pickView(app, prompt, filter) {
  const w = ws(app);
  const pre = [...w.sel].map((id) => w.item(id)).find((it) => it?.kind === 'view' && filter(it.obj))?.obj;
  if (pre) return Promise.resolve(pre);
  return new Promise((resolve) => {
    let done = false;
    w.startTool({
      id: 'pickView', hint: prompt,
      move: (q) => { const v = w.viewAt(q); w.setHover(v && filter(v) ? v.id : null); },
      down: (q) => { const v = w.viewAt(q); if (v && filter(v)) { done = true; w.setHover(null); w.endTool(); resolve(v); } },
      cancel: () => { if (!done) { w.setHover(null); resolve(null); } },
    });
  });
}

/** The holes a view shows now. */
const holesOf = (app, v) => viewHoles(designHoles(app, threadNotes(app.doc)), ws(app).viewData.get(v.id));

// ======================================================================== symbols
const DEFAULTS = {
  fcf: { char: 'position', dia: true, tol: '.010', mods: ['M'], datums: [{ l: 'A' }, { l: 'B' }, { l: 'C' }] },
  datum: { letter: 'A' },
  surface: { type: 'removal', ra: '63', raMin: '', method: '', lay: '', allowance: '', leader: true },
  edge: { type: '-', size: '0.3', size2: '' },
  weld: { arrow: { type: 'fillet', size: '1/4' }, other: null, dir: 'right' },
  holenote: { places: 3, count: 'one' },
  chamfer: { form: 'dxa', fmt: 'frac', places: 3 },
};

/** The dialog's rows for a symbol's fields; `get()` hands back what they say (for FIELDS_OF). */
function symbolRows(dlg, kind, rec) {
  const opt = (list) => list.map(([value, label]) => ({ value, label }));
  if (kind === 'fcf') {
    const chars = dlg.dropdown('char', 'Characteristic', SYMBOLS.characteristics.map((c) => ({ value: c.id, label: c.label })), rec.char);
    const dia = dlg.check('dia', 'Diameter Zone', !!rec.dia);
    const tol = dlg.text('tol', 'Tolerance', rec.tol || '', { placeholder: '.010' });
    const mods = [['', 'None'], ...SYMBOLS.modifiers.map((m) => [m.id, `${m.letter} (${m.label})`])];
    const m1 = dlg.dropdown('mod1', 'Modifier', opt(mods), rec.mods?.[0] || '');
    const m2 = dlg.dropdown('mod2', 'Second Modifier', opt(mods), rec.mods?.[1] || '');
    const proj = dlg.text('proj', 'Projected Height', rec.proj || '', { placeholder: '.50 (with P)' });
    const dm = [['', 'None'], ['M', 'M'], ['L', 'L'], ['S', 'S']];
    const datums = ['Primary Datum', 'Secondary Datum', 'Tertiary Datum'].map((label, k) => [dlg.text(`d${k}`, label, rec.datums?.[k]?.l || '', { placeholder: 'ABC'[k] }), dlg.dropdown(`dm${k}`, `${label.split(' ')[0]} Modifier`, opt(dm), rec.datums?.[k]?.m || '')]);
    dlg.group('LOWER ROW (COMPOSITE)', { collapsed: !rec.composite });
    const comp = dlg.check('comp', 'Composite', !!rec.composite);
    const ctol = dlg.text('ctol', 'Lower Tolerance', rec.composite?.tol || '', { placeholder: '.004' });
    const cdia = dlg.check('cdia', 'Lower Diameter Zone', rec.composite ? !!rec.composite.dia : true);
    const cdat = dlg.text('cdat', 'Lower Datums', (rec.composite?.datums || []).map((d) => d.l).join(' '), { placeholder: 'A' });
    dlg.endGroup();
    const show = () => { dlg.show('proj', m1.value === 'P' || m2.value === 'P'); for (const id of ['ctol', 'cdia', 'cdat']) dlg.show(id, comp.value); };
    show();
    return {
      show,
      get: () => ({
        char: chars.value, dia: dia.value, tol: tol.value, mods: [m1.value, m2.value].filter(Boolean), proj: proj.value,
        datums: datums.map(([l, m]) => (l.value.trim() ? { l: l.value, m: m.value } : null)),
        composite: comp.value ? { tol: ctol.value, dia: cdia.value, datums: cdat.value.split(/[\s,]+/).filter(Boolean).map((l) => ({ l })) } : null,
      }),
    };
  }
  if (kind === 'datum') {
    const letter = dlg.text('letter', 'Letter', rec.letter || 'A');
    return { get: () => ({ letter: letter.value }) };
  }
  if (kind === 'surface') {
    const type = dlg.dropdown('type', 'Symbol', SYMBOLS.surface.map((s) => ({ value: s.id, label: s.label })), rec.type);
    const ra = dlg.text('ra', 'Roughness (Ra)', rec.ra || '', { placeholder: '63' });
    const rmin = dlg.text('raMin', 'Minimum Roughness', rec.raMin || '', { placeholder: 'only with a range' });
    const method = dlg.text('method', 'Production Method', rec.method || '', { placeholder: 'GRIND' });
    const lay = dlg.dropdown('lay', 'Lay', SYMBOLS.lays.map((l) => ({ value: l.id, label: l.label })), rec.lay || '');
    const allowance = dlg.text('allowance', 'Machining Allowance', rec.allowance || '', { placeholder: '.06' });
    const all = dlg.check('allAround', 'All Around', !!rec.allAround);
    const leader = dlg.check('leader', 'Leader', rec.leader !== false);
    return { get: () => ({ type: type.value, ra: ra.value, raMin: rmin.value, method: method.value, lay: lay.value, allowance: allowance.value, allAround: all.value, leader: leader.value }) };
  }
  if (kind === 'edge') {
    const type = dlg.dropdown('type', 'Edge', SYMBOLS.edgeTypes.map((e) => ({ value: e.id, label: e.label })), rec.type || '-');
    const size = dlg.text('size', 'Size', rec.size || '', { placeholder: '0.3' });
    const size2 = dlg.text('size2', 'Second Size', rec.size2 || '', { placeholder: 'the other limit, or a direction' });
    return { get: () => ({ type: type.value, size: size.value, size2: size2.value }) };
  }
  if (kind === 'weld') {
    const sides = {};
    const welds = SYMBOLS.welds.map((x) => ({ value: x.id, label: x.label }));
    for (const [key, title] of [['arrow', 'ARROW SIDE'], ['other', 'OTHER SIDE']]) {
      const s = rec[key] || { type: 'none' };
      dlg.group(title, { collapsed: key === 'other' && !rec.other });
      const p = `${key}.`;
      sides[key] = {
        type: dlg.dropdown(`${p}type`, 'Weld', welds, s.type || 'none'),
        size: dlg.text(`${p}size`, 'Size', s.size || '', { placeholder: '1/4' }),
        throat: dlg.text(`${p}throat`, 'Effective Throat', s.throat || '', { placeholder: '(groove) 5/16' }),
        length: dlg.text(`${p}length`, 'Length', s.length || '', { placeholder: '2' }),
        pitch: dlg.text(`${p}pitch`, 'Pitch', s.pitch || '', { placeholder: '6 (with a length)' }),
        angle: dlg.text(`${p}angle`, 'Groove Angle', s.angle || '', { placeholder: '60' }),
        root: dlg.text(`${p}root`, 'Root Opening', s.root || '', { placeholder: '1/8' }),
        count: dlg.text(`${p}count`, 'Number of Welds', s.count || '', { placeholder: '4' }),
        contour: dlg.dropdown(`${p}contour`, 'Contour', SYMBOLS.contours.map((c) => ({ value: c.id, label: c.label })), s.contour || ''),
        finish: dlg.dropdown(`${p}finish`, 'Finish', SYMBOLS.finishes.map((c) => ({ value: c.id, label: c.label })), s.finish || ''),
        centered: dlg.check(`${p}centered`, 'No Side (on the line)', !!s.centered),
      };
      dlg.endGroup();
    }
    const all = dlg.check('allAround', 'Weld All Around', !!rec.allAround);
    const field = dlg.check('field', 'Field Weld', !!rec.field);
    const stagger = dlg.check('stagger', 'Staggered', !!rec.stagger);
    const tail = dlg.text('tail', 'Tail Note', rec.tail || '', { placeholder: 'GMAW, a spec or a detail' });
    const box = dlg.check('tailBox', 'Closed Tail', !!rec.tailBox);
    const dir = dlg.seg('dir', 'Reference Line', [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }], rec.dir || 'right');
    const show = () => {
      for (const key of ['arrow', 'other']) {
        const S = sides[key], t = S.type.value, def = SYMBOLS.welds.find((x) => x.id === t) || {};
        const id = (k) => `${key}.${k}`;
        dlg.show(id('size'), !!def.size); dlg.show(id('throat'), !!def.groove); dlg.show(id('length'), !!def.length); dlg.show(id('pitch'), !!def.length);
        dlg.show(id('angle'), !!def.angle); dlg.show(id('root'), !!def.groove || t === 'plug'); dlg.show(id('count'), !!def.count);
        dlg.show(id('contour'), t !== 'none'); dlg.show(id('finish'), t !== 'none' && !!S.contour.value); dlg.show(id('centered'), t === 'spot' || t === 'seam');
      }
      dlg.show('stagger', sides.arrow.type.value !== 'none' && sides.other.type.value !== 'none');
    };
    show();
    const side = (S) => (S.type.value === 'none' ? null : Object.fromEntries(Object.entries(S).map(([k, i]) => [k, i.value])));
    return { show, dir, get: () => ({ arrow: side(sides.arrow), other: side(sides.other), allAround: all.value, field: field.value, stagger: stagger.value, tail: tail.value, tailBox: box.value, dir: dir.value }) };
  }
  if (kind === 'holenote') {
    const places = dlg.dropdown('places', 'Precision', TOL_PLACES.slice(0, 4).map((n) => ({ value: String(n), label: decText(0, n).replace(/0/g, 'X') })), String(rec.places || 3));
    const count = dlg.seg('count', 'Count', [{ value: 'one', label: 'This Hole' }, { value: 'all', label: 'Same Size (nX)' }], rec.count || 'one');
    const one = dlg.check('oneLine', 'One Line', !!rec.oneLine);
    return { get: () => ({ places: Number(places.value), count: count.value, oneLine: one.value }) };
  }
  if (kind === 'chamfer') {
    const form = dlg.seg('form', 'Note', [{ value: 'dxa', label: 'Distance x Angle' }, { value: 'dxd', label: 'Distance x Distance' }], rec.form || 'dxa');
    const fmt = dlg.seg('fmt', 'Units', [{ value: 'frac', label: 'Fraction' }, { value: 'dec', label: 'Decimal' }], rec.fmt || 'frac');
    const places = dlg.dropdown('places', 'Precision', TOL_PLACES.slice(0, 4).map((n) => ({ value: String(n), label: decText(0, n).replace(/0/g, 'X') })), String(rec.places || 3));
    return { get: () => ({ form: form.value, fmt: fmt.value, places: Number(places.value) }) };
  }
  return { get: () => ({}) };
}

/**
 * Place a symbol (kind: fcf | datum | surface | edge | weld | holenote | chamfer), or edit `edit` (its record). Steps: what
 * it points at (an edge or point of a view; a dimension for a frame or a datum hung on one; a hole; a chamfer's line), then
 * where it goes; OK makes it.
 */
export async function symbolCmd(app, kind, { edit = null } = {}) {
  const w = ws(app);
  if (!w?.drawing) return;
  const [title, icon, undo] = TITLES[kind];
  const rec = edit ? JSON.parse(JSON.stringify(edit)) : { id: did('d'), kind, ...JSON.parse(JSON.stringify(DEFAULTS[kind])) };
  const st = { stage: edit ? 'done' : 'target', q: null, snap: null, hoverDim: null, hole: null, line: null };
  let dirTouched = false;
  const attachOpts = kind === 'fcf' ? [{ value: 'leader', label: 'Leader' }, { value: 'dim', label: 'Dimension' }, { value: 'none', label: 'None' }] : kind === 'datum' ? [{ value: 'edge', label: 'Edge' }, { value: 'dim', label: 'Dimension' }] : null;
  const hints = {
    target: { fcf: 'Click the edge or point the frame points at', fcfdim: 'Click the dimension the frame goes under', fcfnone: 'Click where the frame goes', datum: 'Click the edge the datum stands on', datumdim: 'Click the dimension of the feature', surface: 'Click the surface (its edge in a view)', edge: 'Click the edge', weld: 'Click the joint the arrow points at', holenote: 'Click a hole in a view', chamfer: 'Click a chamfer\'s line in a view' }[kind],
    place: 'Click where it goes, then OK',
  };
  const dlg = new CommandDialog(app, {
    title: edit ? `EDIT ${title}` : title, icon,
    onOK: async () => {
      let fields;
      try { fields = FIELDS_OF[kind](rows.get()); } catch (e) { dlg.message(e.message); return false; }
      // 0.115.0 fix: a second datum of one letter on the sheet is said (a letter names one feature)
      const clash = kind === 'datum' ? datumClash(w.sheet?.dims, fields.letter, edit?.id || null) : null;
      if (edit) {
        w.endTool();
        await w.edit(`Edit ${undo.toLowerCase()}`, (d, s) => { const o = s.dims.find((x) => x.id === edit.id); if (o) setSymFields(o, fields); }, { recompute: false });
        if (clash) toast(clash, 'warn', 6000);
        return true;
      }
      if (!rec.off) { dlg.message(kind === 'holenote' || kind === 'chamfer' ? 'Click the note\'s place on the sheet first' : 'Click the symbol\'s place on the sheet first', 'info'); return false; }
      setSymFields(rec, fields);
      if (kind === 'holenote' && st.hole) rec.saved = linesText(holeNoteLines(st.hole, { places: rec.places })).replace(/\n/g, ' ');
      w.endTool();
      await w.edit(undo, (d, s) => { s.dims.push(rec); }, { recompute: false });
      w.sel.clear(); w.sel.add(rec.id); w.render();
      if (clash) toast(clash, 'warn', 6000);
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const attach = attachOpts && !edit ? dlg.seg('attach', 'Attach To', attachOpts, attachOpts[0].value) : null;
  const rows = symbolRows(dlg, kind, rec);
  if (rows.dir) rows.dir.onChange = () => { dirTouched = true; };
  const mode = () => (attach ? attach.value : null);
  dlg.onChange((id) => {
    rows.show?.();
    if (id === 'attach') { reset(); }
    try { setSymFields(preview, rows.get()); dlg.message(''); } catch (e) { dlg.message(e.message, 'warn'); }
    w.renderOverlay();
  });
  const preview = { ...rec };
  try { setSymFields(preview, rows.get()); } catch { /* shown on OK */ }
  if (edit) { dlg.info('Change what it says; drag it on the sheet to move it.'); return; }
  const hintNow = () => {
    if (st.stage === 'place' || st.stage === 'placed') { w.hint(hints.place); return; }
    if (kind === 'fcf' && mode() === 'dim') w.hint('Click the dimension the frame goes under');
    else if (kind === 'datum' && mode() === 'dim') w.hint('Click the dimension of the feature');
    else w.hint(hints.target);
  };
  const reset = () => { st.stage = mode() === 'none' ? 'place' : 'target'; delete rec.view; delete rec.ta; delete rec.dim; delete rec.off; st.snap = null; w.setHover(null); hintNow(); };
  /** The dimension under the pointer (a frame or datum hung on it). */
  const dimUnder = (e) => { const id = w.targetId(e?.target); const it = id && w.item(id); return it?.kind === 'dim' && !isSym(it.obj) && it.obj.view ? it.obj : null; };
  const setTarget = async (q, e) => {
    if ((kind === 'fcf' || kind === 'datum') && mode() === 'dim') {
      const dm = dimUnder(e);
      if (!dm) return false;
      rec.dim = dm.id; rec.view = dm.view; rec.off = [0, 0];
      return 'done';
    }
    if (kind === 'holenote') {
      const v = w.viewAt(q, 0.05);
      const X = v && w.xfs.get(v.id);
      if (!v || !X || !MODEL(v)) return false;
      const hole = holeAt(holesOf(app, v), X.U(q), 0.08 / X.s);
      if (!hole) { toast('That is no hole a Hole, a Thread or a round Extrude cut made: click its circle, or its side seen across', 'info', 4000); return false; }
      rec.view = v.id; rec.hole = hole.key; st.hole = hole;
      return true;
    }
    if (kind === 'chamfer') {
      const s = st.snap;
      if (s?.type !== 'line') return false;
      const X = w.xfs.get(s.view);
      const lines = w.snaps.lines.filter((l) => l.view === s.view && l !== s);
      const near = (p) => lines.find((l) => Math.hypot(l.a[0] - p[0], l.a[1] - p[1]) < 1e-4 || Math.hypot(l.b[0] - p[0], l.b[1] - p[1]) < 1e-4);
      const way = (l, p) => { const o = Math.hypot(l.a[0] - p[0], l.a[1] - p[1]) < 1e-4 ? l.b : l.a; const d = [o[0] - p[0], o[1] - p[1]], L = Math.hypot(d[0], d[1]) || 1; return [d[0] / L, d[1] / L]; };
      const la = near(s.a), lb = near(s.b);
      if (!la || !lb || !X) { toast('Click the chamfer\'s own line, between the two edges it cuts across', 'info', 4000); return false; }
      const u1 = way(la, s.a), u2 = way(lb, s.b);
      if (!chamferSizes(s.a, s.b, u1, u2)) { toast('Those edges do not meet at a corner the chamfer cut', 'info'); return false; }
      rec.view = s.view;
      rec.a = await w.anchorFor({ type: 'point', view: s.view, p: s.a });
      rec.b = await w.anchorFor({ type: 'point', view: s.view, p: s.b });
      rec.u1 = u1; rec.u2 = u2;
      return true;
    }
    const s = st.snap;
    const v = s ? w.item(s.view)?.obj : w.viewAt(q, 0.05);
    if (!v) { rec.ta = [...q]; delete rec.view; return true; }
    const X = w.xfs.get(v.id);
    if (!X) return false;
    rec.view = v.id;
    if (s?.type === 'point') rec.ta = await w.anchorFor(s);
    else if (s?.type === 'circle') { const u = X.U(q), d = [u[0] - s.c[0], u[1] - s.c[1]], L = Math.hypot(d[0], d[1]) || 1; rec.ta = { p: [s.c[0] + (d[0] / L) * s.r, s.c[1] + (d[1] / L) * s.r] }; }
    else if (s?.type === 'line') {
      const u = X.U(q), ab = [s.b[0] - s.a[0], s.b[1] - s.a[1]], L2 = ab[0] ** 2 + ab[1] ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((u[0] - s.a[0]) * ab[0] + (u[1] - s.a[1]) * ab[1]) / L2));
      rec.ta = { p: [s.a[0] + ab[0] * t, s.a[1] + ab[1] * t] };
      if (kind === 'datum') { const L = Math.sqrt(L2); rec.ta.dir = [ab[0] / L, ab[1] / L]; }
    } else rec.ta = { p: X.U(q) };
    return true;
  };
  const place = (q) => {
    const X = rec.view ? w.xfs.get(rec.view) : null;
    if (rec.dim) { st.stage = 'done'; return; }
    rec.off = X ? [q[0] - X.at[0], q[1] - X.at[1]] : [...q];
    if (rec.view && !X) rec.off = [...q];
    if (kind === 'weld' && !dirTouched && rec.ta) {
      // the reference line runs away from the joint
      const tq = X ? X.P(rec.ta.p || rec.ta) : rec.ta;
      rows.dir.value = q[0] >= tq[0] ? 'right' : 'left';
    }
  };
  w.startTool({
    id: `dw.${kind}`, hint: '',
    move: (q, e) => {
      st.q = q;
      if (st.stage === 'target') {
        if ((kind === 'fcf' || kind === 'datum') && mode() === 'dim') { const dm = dimUnder(e); w.setHover(dm?.id || null); return; }
        if (kind === 'holenote') { const v = w.viewAt(q, 0.05); w.setHover(v && MODEL(v) ? v.id : null); return; }
        st.snap = w.snapAt(q, { kinds: new Set(kind === 'chamfer' ? ['line'] : ['point', 'line', 'circle']) });
      }
    },
    down: async (q, e) => {
      if (st.stage === 'target') {
        const r = await setTarget(q, e);
        if (!r) return;
        w.setHover(null);
        st.snap = null;
        if (r === 'done') { st.stage = 'done'; w.hint('Change what it says, then OK'); dlg.ok(); return; }
        st.stage = 'place'; hintNow();
        return;
      }
      if (st.stage === 'place' || st.stage === 'placed') { place(q); st.stage = 'placed'; w.hint('Click again to move it, or OK'); }
    },
    overlay: () => {
      let out = st.snap ? w.snapMarkup(st.snap) : '';
      if (st.stage === 'target') return out;
      const X = rec.view ? w.xfs.get(rec.view) : null;
      const pos = st.stage === 'placed' ? (X ? [X.at[0] + rec.off[0], X.at[1] + rec.off[1]] : rec.off) : st.q;
      if (!pos) return out;
      const tp = rec.ta?.p || rec.ta;
      let tgt = Array.isArray(tp) ? (X ? X.P(tp) : tp) : null;
      let lines = null;
      if (kind === 'holenote' && st.hole) { lines = holeNoteLines(st.hole, { places: preview.places || 3 }); if (X) { const c = X.P(st.hole.c); tgt = c; } }
      if (kind === 'chamfer' && rec.a && X) { const sz = chamferSizes(rec.a.p, rec.b.p, rec.u1, rec.u2); lines = [[chamferText(preview, sz, w.drawing.style)]]; tgt = X.P([(rec.a.p[0] + rec.b.p[0]) / 2, (rec.a.p[1] + rec.b.p[1]) / 2]); }
      const pv = { ...preview, kind, dir: kind === 'weld' ? rows.dir.value : preview.dir };
      const s = symbolOut(pv, { pos, tgt, lines, tgtDir: null, dimLay: null });
      if (s) out += `<g opacity=".85">${primsSVG(s.prims, ACCENT, 0.008)}</g>`;
      return out;
    },
    escape: () => { if (st.stage !== 'target' && !(kind === 'fcf' && mode() === 'none')) { reset(); return true; } return false; },
    cancel: () => { w.setHover(null); dlg.close(true); },
  });
  hintNow();
  if (mode() === 'none') st.stage = 'place';
}

/**
 * Edit a symbol (Edit…, double-click): the drawing's EDIT window (as Edit Dimension and Edit View) with the rows its
 * placing dialog has; OK changes it in one undo step, Cancel leaves it. Move it by dragging it on the sheet.
 */
export function editSymbol(app, dm) {
  const w = ws(app);
  if (!w?.drawing || !TITLES[dm.kind]) return;
  const [title, , undo] = TITLES[dm.kind];
  const form = new EditRows();
  const rows = symbolRows(form, dm.kind, JSON.parse(JSON.stringify(dm)));
  if (rows.show) form.onChange(() => rows.show());
  modal({
    title: `EDIT ${title}`, width: 460, body: form.el,
    buttons: [
      { label: 'OK', primary: true, action: async () => {
        let fields;
        try { fields = FIELDS_OF[dm.kind](rows.get()); } catch (e) { toast(e.message, 'error', 5000); return false; }
        await w.edit(`Edit ${undo.toLowerCase()}`, (d, s) => { const o = s.dims.find((x) => x.id === dm.id); if (o) setSymFields(o, fields); }, { recompute: false });
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
}

// ======================================================================== tolerances
/** Rows for a tolerance in a modal (Edit Dimension, Document Settings): { rows, read() -> tolerance | {kind: 'none'} | undefined }. */
export function tolRows(t, { dflt = null, size = null } = {}) {
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const sel = (opts, v) => { const s = h('select', { class: 'inp' }, opts.map((o) => h('option', { value: o.value }, o.label))); s.value = v; return s; };
  const cur = t === undefined ? (dflt ? '' : 'none') : t?.kind || 'none';
  const kinds = [...(dflt !== null ? [{ value: '', label: `Document (${TOL_KINDS.find((k) => k.value === (dflt?.kind || 'none'))?.label || 'None'})` }] : []), ...TOL_KINDS];
  const kind = sel(kinds, cur);
  const upper = h('input', { class: 'inp', value: t?.upper != null ? decText(t.upper, t.places || 3, { sign: t.kind === 'deviation' || t.kind === 'limits' }) : '.005' });
  const lower = h('input', { class: 'inp', value: t?.lower != null ? decText(t.lower, t.places || 3, { sign: true }) : '-.005' });
  const places = sel(TOL_PLACES.map((n) => ({ value: String(n), label: decText(0, n).replace(/0/g, 'X') })), String(t?.places || 3));
  const fit = sel(fitChoices(), t?.fit || 'H7/g6');
  const member = sel([{ value: 'hole', label: 'Hole' }, { value: 'shaft', label: 'Shaft' }], t?.member || 'hole');
  const show = sel(FIT_SHOWS, t?.fitShow || 'class');
  const rUp = row('Upper', upper), rLo = row('Lower', lower), rPl = row('Precision', places), rFit = row('Fit', fit), rMem = row('Fit Member', member), rShow = row('Fit Shows', show);
  const vis = () => {
    const k = kind.value;
    rUp.style.display = ['symmetric', 'deviation', 'limits'].includes(k) ? '' : 'none';
    rUp.querySelector('label').textContent = k === 'symmetric' ? 'Tolerance (±)' : 'Upper';
    rLo.style.display = ['deviation', 'limits'].includes(k) ? '' : 'none';
    rPl.style.display = k && k !== 'none' && k !== 'basic' && k !== 'reference' ? '' : 'none';
    for (const r of [rFit, rMem, rShow]) r.style.display = k === 'fit' ? '' : 'none';
  };
  kind.onchange = vis;
  vis();
  return {
    rows: [row('Tolerance', kind), rUp, rLo, rPl, rFit, rMem, rShow],
    read() {
      const k = kind.value;
      if (k === '') return undefined;
      if (k === 'none') return { kind: 'none' };
      return tolFields({ kind: k, upper: Number(upper.value), lower: Number(lower.value), value: Number(upper.value), places: Number(places.value), fit: fit.value, show: show.value, member: member.value }, size);
    },
  };
}

/** Tolerance: the picked dimensions' tolerance (or the one clicked), its preview on the sheet while the dialog is open. */
export async function toleranceCmd(app) {
  const w = ws(app);
  const ok = (dm) => dm && ['linear', 'diameter', 'radius', 'angular', 'ordinate', 'arclen'].includes(dm.kind);
  let dims = [...w.sel].map((id) => w.item(id)).filter((it) => it?.kind === 'dim' && ok(it.obj)).map((it) => it.obj);
  if (!dims.length) {
    dims = await new Promise((resolve) => {
      let done = false;
      w.startTool({
        id: 'dw.tolerance', hint: 'Select a dimension',
        move: (q, e) => { const id = w.targetId(e?.target); const it = id && w.item(id); w.setHover(it?.kind === 'dim' && ok(it.obj) ? id : null); },
        down: (q, e) => { const id = w.targetId(e?.target); const it = id && w.item(id); if (it?.kind === 'dim' && ok(it.obj)) { done = true; w.setHover(null); w.endTool(); resolve([it.obj]); } },
        cancel: () => { if (!done) { w.setHover(null); resolve([]); } },
      });
    });
  }
  if (!dims.length) return;
  const was = dims.map((d) => (Object.hasOwn(d, 'tol') ? JSON.parse(JSON.stringify(d.tol)) : undefined));
  const restore = () => dims.forEach((d, i) => { if (was[i] === undefined) delete d.tol; else d.tol = was[i]; });
  const t0 = dims[0].tol;
  const st = w.drawing.style || {};
  const dlg = new CommandDialog(app, {
    title: 'TOLERANCE', icon: 'dw-tolerance',
    onOK: async () => {
      let t;
      try { t = read(); } catch (e) { dlg.message(e.message); return false; }
      restore();
      await w.edit(dims.length > 1 ? 'Tolerances' : 'Tolerance', () => { for (const d of dims) { if (t === undefined) delete d.tol; else d.tol = t; } }, { recompute: false });
      return true;
    },
    onCancel: () => { restore(); w.render(); },
  });
  const kinds = [{ value: '', label: `Document (${TOL_KINDS.find((k) => k.value === (st.tol?.kind || 'none'))?.label || 'None'})` }, ...TOL_KINDS];
  const kind = dlg.dropdown('kind', 'Tolerance', kinds, t0 === undefined ? '' : t0?.kind || 'none');
  const upper = dlg.value('upper', 'Upper', { kind: 'length', expr: t0?.upper != null ? decText(t0.upper, 4) : '.005', hint: false });
  const lower = dlg.value('lower', 'Lower', { kind: 'length', expr: t0?.lower != null ? decText(t0.lower, 4) : '-.005', hint: false });
  const places = dlg.dropdown('places', 'Precision', TOL_PLACES.map((n) => ({ value: String(n), label: decText(0, n).replace(/0/g, 'X') })), String(t0?.places || 3));
  const fit = dlg.dropdown('fit', 'Fit', fitChoices(), t0?.fit || 'H7/g6');
  const member = dlg.seg('member', 'Fit Member', [{ value: 'hole', label: 'Hole' }, { value: 'shaft', label: 'Shaft' }], t0?.member || 'hole');
  const show = dlg.dropdown('show', 'Fit Shows', FIT_SHOWS, t0?.fitShow || 'class');
  dlg.info(`${dims.length} dimension${dims.length === 1 ? '' : 's'}. Tolerances are written in decimals at the precision picked; a fit is worked out for the size the dimension measures.`);
  const size = () => {
    const d = dims[0], vw = w.item(d.view)?.obj, X = w.xfs.get(d.view);
    return Math.abs(measureDim(d, anchorPoints(d, vw && X ? X.U([vw.at[0] + d.off[0], vw.at[1] + d.off[1]]) : null)));
  };
  const read = () => {
    const k = kind.value;
    if (k === '') return undefined;
    if (k === 'none') return { kind: 'none' };
    return tolFields({ kind: k, upper: upper.value, lower: lower.value, value: upper.value, places: Number(places.value), fit: fit.value, show: show.value, member: member.value }, dims[0].kind === 'angular' ? null : size());
  };
  const vis = () => {
    const k = kind.value;
    dlg.show('upper', ['symmetric', 'deviation', 'limits'].includes(k));
    upper.row.querySelector(':scope > label').textContent = k === 'symmetric' ? 'Tolerance (±)' : 'Upper';
    dlg.show('lower', ['deviation', 'limits'].includes(k));
    dlg.show('places', !['', 'none', 'basic', 'reference'].includes(k));
    for (const id of ['fit', 'member', 'show']) dlg.show(id, k === 'fit');
  };
  const live = () => {
    vis();
    try { const t = read(); dims.forEach((d) => { if (t === undefined) delete d.tol; else d.tol = t; }); dlg.message(''); } catch (e) { dlg.message(e.message, 'warn'); }
    w.render();
  };
  dlg.onChange(live);
  vis();
}

// ======================================================================== views
/** Auxiliary View: a view square to an edge picked in a model view, placed along the line it projects on. */
export async function auxViewCmd(app) {
  const w = ws(app);
  const parent = await pickView(app, 'Select the parent view', MODEL);
  if (!parent) return;
  const X = w.xfs.get(parent.id);
  if (!X) { toast('That view has no geometry yet', 'warn'); return; }
  const dw = w.drawing, sh = w.sheet;
  const st = { stage: 'edge', snap: null, edge: null, cur: null, q: null };
  const cache = new Map();
  const viewFor = (s) => {
    if (!cache.has(s)) {
      const v = { id: did('v'), type: 'aux', parent: parent.id, aux: { e: st.edge.e, s }, at: [0, 0], label: 'AUXILIARY VIEW', ...bodiesFrom(sh, parent) };
      cache.set(s, { v, data: w.engine.compute(dw, sh, v) });
    }
    return cache.get(s);
  };
  const hint = { edge: 'Select an edge of the view to look square at', place: 'Move to the side to look from and click to place the view' };
  w.startTool({
    id: 'dv.aux', hint: hint.edge,
    move: async (q) => {
      st.q = q;
      if (st.stage === 'edge') { st.snap = w.snapAt(q, { kinds: new Set(['line']), view: parent.id }); return; }
      const u = X.U(q);
      const s = auxSide(st.edge.e, st.edge.mid, u);
      const c = viewFor(s);
      const data = await c.data;
      if (st.q !== q) return;
      // along the line it projects on, from the parent's place
      const d = auxSlide(c.v);
      const k = (q[0] - parent.at[0]) * d[0] + (q[1] - parent.at[1]) * d[1];
      // clear of its parent: half the parent's reach that way, half its own, and a little room
      const r = w.viewRect(parent), sc = scaleOf(sh, parent);
      const own = data?.bbox ? Math.max(data.bbox[2] - data.bbox[0], data.bbox[3] - data.bbox[1]) * sc / 2 : 0.5;
      const kMin = Math.abs(d[0]) * (r[2] - r[0]) / 2 + Math.abs(d[1]) * (r[3] - r[1]) / 2 + own + 0.4;
      const kk = Math.max(k, kMin);
      st.cur = { v: c.v, data, at: [parent.at[0] + d[0] * kk, parent.at[1] + d[1] * kk] };
      w.renderOverlay();
    },
    down: async (q) => {
      if (st.stage === 'edge') {
        const s = st.snap;
        if (s?.type !== 'line') return;
        const e = [s.b[0] - s.a[0], s.b[1] - s.a[1]], L = Math.hypot(e[0], e[1]);
        if (!(L > 1e-9)) return;
        st.edge = { e: [e[0] / L, e[1] / L], mid: [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], s };
        st.snap = null; st.stage = 'place'; w.hint(hint.place);
        return;
      }
      if (!st.cur?.data || st.cur.data.error) { if (st.cur?.data?.error) toast(st.cur.data.error, 'warn'); return; }
      const v = { ...st.cur.v, id: did('v'), at: st.cur.at };
      await w.edit('Auxiliary view', (d, s2) => { s2.views.push(v); });
      w.endTool();
      w.sel.clear(); w.sel.add(v.id); w.render();
    },
    overlay: () => {
      let out = st.snap ? w.snapMarkup(st.snap) : '';
      if (st.edge) out += w.snapMarkup({ ...st.edge.s, type: 'line' });
      if (st.cur?.data) {
        out += w.ghostMarkup(st.cur.data, st.cur.at, scaleOf(sh, parent), null, viewCenter(sh, st.cur.v, st.cur.data));
        const k = 1 / (96 * w.zoom);
        out += `<line x1="${f4(parent.at[0])}" y1="${f4(parent.at[1])}" x2="${f4(st.cur.at[0])}" y2="${f4(st.cur.at[1])}" stroke="#d9822b" stroke-width="${f4(1.5 * k)}" stroke-dasharray="${f4(6 * k)} ${f4(4 * k)}"/>`;
      }
      return out;
    },
    escape: () => { if (st.stage === 'place') { st.stage = 'edge'; st.edge = null; st.cur = null; cache.clear(); w.hint(hint.edge); return true; } return false; },
  });
}

/** Break View: pairs of break lines across a view (each pair a stretch taken out), their gap and look. */
export async function breakViewCmd(app, { view = null } = {}) {
  const w = ws(app);
  const v = view || await pickView(app, 'Select the view to break', MODEL);
  if (!v) return;
  const X = w.xfs.get(v.id);
  if (!X) { toast('That view has no geometry yet', 'warn'); return; }
  const pairs = [];
  const st = { first: null, q: null };
  const dlg = new CommandDialog(app, {
    title: 'BREAK VIEW', icon: 'dw-break-view',
    onOK: async () => {
      if (!pairs.length) { dlg.message('Click the two ends of the stretch to take out first', 'info'); return false; }
      if (!(gap.value > 0)) { dlg.message('Gap: more than zero (such as 1/4)'); return false; }
      w.endTool();
      await w.edit('Break view', () => {
        v.breaks = [...(v.breaks || []), ...pairs];
        v.breakGap = gap.value; v.breakStyle = style.value;
      });
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const dir = dlg.seg('dir', 'Orientation', [{ value: 'x', label: 'Horizontal' }, { value: 'y', label: 'Vertical' }], v.breaks?.[0]?.axis || 'x');
  const gap = dlg.value('gap', 'Break Gap', { kind: 'length', expr: w.app.fmtLen?.(v.breakGap || BREAK_GAP) || '1/4' });
  const style = dlg.dropdown('style', 'Break Line', BREAK_STYLES, v.breakStyle || 'jagged');
  const info = dlg.info('');
  const say = () => { info.textContent = `${pairs.length} break${pairs.length === 1 ? '' : 's'} to add. A dimension across a break still measures the part as it is.`; };
  say();
  dlg.onChange((id) => { if (id === 'dir') st.first = null; w.renderOverlay(); });
  const at = (q) => { const u = X.U(q); return dir.value === 'x' ? u[0] : u[1]; };
  w.startTool({
    id: 'dv.break', hint: 'Click where the stretch to take out starts',
    move: (q) => { st.q = q; },
    down: (q) => {
      if (st.first === null) { st.first = at(q); w.hint('Click where it ends'); return; }
      const a = st.first, b = at(q);
      st.first = null;
      if (Math.abs(b - a) < 1e-4) return;
      pairs.push({ axis: dir.value, a: Math.min(a, b), b: Math.max(a, b) });
      say();
      w.hint('Click the start of another stretch, or OK');
    },
    overlay: () => {
      const r = w.viewRect(v), k = 1 / (96 * w.zoom);
      const line = (val) => {
        const p = dir.value === 'x' ? X.P([val, 0])[0] : X.P([0, val])[1];
        return dir.value === 'x' ? `<line x1="${f4(p)}" y1="${f4(r[1] - 0.15)}" x2="${f4(p)}" y2="${f4(r[3] + 0.15)}" stroke="#d9822b" stroke-width="${f4(2 * k)}"/>` : `<line x1="${f4(r[0] - 0.15)}" y1="${f4(p)}" x2="${f4(r[2] + 0.15)}" y2="${f4(p)}" stroke="#d9822b" stroke-width="${f4(2 * k)}"/>`;
      };
      let out = '';
      for (const pr of pairs) {
        const a = pr.axis === 'x' ? X.P([pr.a, 0])[0] : X.P([0, pr.a])[1], b = pr.axis === 'x' ? X.P([pr.b, 0])[0] : X.P([0, pr.b])[1];
        out += pr.axis === 'x' ? `<rect x="${f4(Math.min(a, b))}" y="${f4(r[1] - 0.15)}" width="${f4(Math.abs(b - a))}" height="${f4(r[3] - r[1] + 0.3)}" fill="rgba(217,130,43,.15)" stroke="#d9822b" stroke-width="${f4(k)}"/>` : `<rect x="${f4(r[0] - 0.15)}" y="${f4(Math.min(a, b))}" width="${f4(r[2] - r[0] + 0.3)}" height="${f4(Math.abs(b - a))}" fill="rgba(217,130,43,.15)" stroke="#d9822b" stroke-width="${f4(k)}"/>`;
      }
      if (st.first !== null) out += line(st.first);
      if (st.q) out += line(at(st.q));
      return out;
    },
    escape: () => { if (st.first !== null) { st.first = null; w.hint('Click where the stretch to take out starts'); return true; } return false; },
    cancel: () => dlg.close(true),
  });
}

/** Crop View: a rectangle, circle or outline drawn on a view; only what is inside it is drawn. */
export async function cropViewCmd(app, { view = null } = {}) {
  const w = ws(app);
  const v = view || await pickView(app, 'Select the view to crop', MODEL);
  if (!v) return;
  const X = w.xfs.get(v.id);
  if (!X) { toast('That view has no geometry yet', 'warn'); return; }
  const st = { pts: [], q: null, done: null };
  const dlg = new CommandDialog(app, {
    title: 'CROP VIEW', icon: 'dw-crop-view',
    onOK: async () => {
      const pts = st.done || (shape.value === 'polygon' && st.pts.length >= 3 ? st.pts.map((q) => X.U(q)) : null);
      if (!pts) { dlg.message(shape.value === 'polygon' ? 'Click three corners or more of the outline' : 'Click the two points of the shape on the view', 'info'); return false; }
      w.endTool();
      await w.edit('Crop view', () => { v.cropShape = { pts }; if (show.value) v.cropShow = true; else delete v.cropShow; });
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const shape = dlg.seg('shape', 'Shape', [{ value: 'rect', label: 'Rectangle' }, { value: 'circle', label: 'Circle' }, { value: 'polygon', label: 'Outline' }], 'rect');
  const show = dlg.check('show', 'Show Boundary', !!v.cropShow);
  const hint = () => w.hint(shape.value === 'polygon' ? 'Click the corners of the outline; click the first again (or OK) to close it' : shape.value === 'circle' ? 'Click the center, then the radius' : 'Click one corner, then the other');
  dlg.onChange((id) => { if (id === 'shape') { st.pts = []; st.done = null; hint(); } w.renderOverlay(); });
  w.startTool({
    id: 'dv.cropView', hint: '',
    move: (q) => { st.q = q; },
    down: (q) => {
      if (st.done) { st.pts = []; st.done = null; }
      if (shape.value === 'polygon') {
        if (st.pts.length >= 3 && Math.hypot(q[0] - st.pts[0][0], q[1] - st.pts[0][1]) < 0.08) { st.done = st.pts.map((p) => X.U(p)); w.hint('OK to crop, or click to start again'); return; }
        st.pts.push(q);
        return;
      }
      st.pts.push(q);
      if (st.pts.length === 2) { st.done = cropOutline(shape.value === 'circle' ? 'circle' : 'rect', X.U(st.pts[0]), X.U(st.pts[1])); w.hint('OK to crop, or click to start again'); }
    },
    overlay: () => {
      const k = 1 / (96 * w.zoom);
      const pts = st.done ? st.done.map((p) => X.P(p)) : st.pts.length && st.q ? (shape.value === 'polygon' ? [...st.pts, st.q] : cropOutline(shape.value === 'circle' ? 'circle' : 'rect', st.pts[0], st.q)) : [];
      if (pts.length < 2) return '';
      return `<polygon points="${pts.map((p) => `${f4(p[0])},${f4(p[1])}`).join(' ')}" fill="rgba(47,143,216,.06)" stroke="${ACCENT}" stroke-width="${f4(1.5 * k)}" stroke-dasharray="${f4(6 * k)} ${f4(3 * k)}"/>`;
    },
    key: (e) => { if (e.key === 'Enter' && shape.value === 'polygon' && st.pts.length >= 3) { st.done = st.pts.map((p) => X.U(p)); dlg.ok(); return true; } return false; },
    escape: () => { if (st.pts.length) { st.pts = []; st.done = null; hint(); return true; } return false; },
    cancel: () => dlg.close(true),
  });
  hint();
}

/** Exploded View: a base view of the design pulled apart as its Explode sets it, with its trails. */
export async function explodedViewCmd(app) {
  const w = ws(app);
  if (!app.exploder?.has?.()) { toast('The design has no exploded arrangement: make one with Explode first', 'info', 5000); return; }
  const dw = w.drawing, sh = w.sheet;
  const v = { id: did('v'), type: 'base', orient: 'iso-tr', scale: 1, at: null, style: 'visible', tangent: false, explode: true, trails: true, label: 'EXPLODED VIEW' };
  let data = await w.engine.compute(dw, sh, v);
  const e = data?.bbox ? [Math.max(data.bbox[2] - data.bbox[0], 0.5), Math.max(data.bbox[3] - data.bbox[1], 0.5)] : [24, 24];
  v.scale = fitScale(e, [dw.w * 0.5, dw.h * 0.5], dw.style?.scaleForm);
  data = await w.engine.compute(dw, sh, v);
  let q0 = null;
  const dlg = new CommandDialog(app, {
    title: 'EXPLODED VIEW', icon: 'dw-exploded-view',
    onOK: async () => {
      if (!v.at) { dlg.message('Click on the sheet to place the view', 'info'); return false; }
      w.endTool();
      await w.edit('Exploded view', (d, s) => { s.views.push(v); });
      w.sel.clear(); w.sel.add(v.id); w.render();
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const orient = dlg.dropdown('orient', 'Orientation', Object.entries(ORIENTS).map(([k, o]) => ({ value: k, label: o.label })), v.orient);
  const style = dlg.seg('style', 'Style', [{ value: 'hidden', label: 'Visible + hidden', icon: 'visual-style' }, { value: 'visible', label: 'Visible', icon: 'eye' }], v.style);
  const list = scaleList(dw.style?.scaleForm);
  if (!list.some((s) => Math.abs(s - v.scale) < 1e-9)) list.push(v.scale);
  list.sort((a, b) => b - a);
  const scale = dlg.dropdown('scale', 'Scale', list.map((s) => ({ value: String(s), label: formatScale(s, dw.style?.scaleForm) })), String(v.scale));
  const trails = dlg.check('trails', 'Trails', true);
  const label = dlg.text('label', 'Label', v.label);
  dlg.info('The design\'s Explode, fully apart. Change the arrangement with Explode in DESIGN; this view follows it.');
  dlg.onChange(async () => {
    v.orient = orient.value; v.style = style.value; v.scale = Number(scale.value); v.trails = trails.value; v.label = label.value;
    data = await w.engine.compute(dw, sh, v);
    w.renderOverlay();
  });
  w.startTool({
    id: 'dv.exploded', hint: 'Click on the sheet to place the exploded view, then OK',
    move: (q) => { q0 = q; },
    down: (q) => { v.at = q; w.hint('Change the options or click again to move it; OK to finish'); },
    overlay: () => { const at = v.at || q0; return at && data?.curves ? w.ghostMarkup(data, at, v.scale, null, data.center) : ''; },
    cancel: () => dlg.close(true),
  });
}

/** Rows Edit View adds for a view's breaks, crop, explode: { rows, apply() }. */
export function viewModRows(v) {
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const rows = [], todo = [];
  const n = (cleanBreaks(v.breaks).x.length + cleanBreaks(v.breaks).y.length);
  if (n) {
    const keep = h('input', { type: 'checkbox' }); keep.checked = true;
    const st = h('select', { class: 'inp' }, BREAK_STYLES.map((s) => h('option', { value: s.value }, s.label))); st.value = v.breakStyle || 'jagged';
    const gap = h('input', { class: 'inp', value: String(v.breakGap || BREAK_GAP) });
    rows.push(row(`Breaks (${n})`, h('label', { class: 'chk-row' }, keep, h('span', null, 'Keep'))), row('Break Line', st), row('Break Gap', gap));
    todo.push(() => { if (!keep.checked) { delete v.breaks; delete v.breakGap; delete v.breakStyle; return; } v.breakStyle = st.value; const g = Number(gap.value); if (g > 0) v.breakGap = g; });
  }
  if (v.cropShape) {
    const keep = h('input', { type: 'checkbox' }); keep.checked = true;
    const show = h('input', { type: 'checkbox' }); show.checked = !!v.cropShow;
    rows.push(row('Crop', h('label', { class: 'chk-row' }, keep, h('span', null, 'Keep'))), row('Show Boundary', show));
    todo.push(() => { if (!keep.checked) { delete v.cropShape; delete v.cropShow; return; } if (show.checked) v.cropShow = true; else delete v.cropShow; });
  }
  if (v.explode) {
    const tr = h('input', { type: 'checkbox' }); tr.checked = v.trails !== false;
    rows.push(row('Trails', tr));
    todo.push(() => { v.trails = tr.checked; });
  }
  return { rows, apply: () => todo.forEach((f) => f()) };
}

// ======================================================================== hole table
/** Hole Table: the holes a view shows end on, tagged and listed with X / Y from an origin you click. */
export async function holeTableCmd(app, { edit = null } = {}) {
  const w = ws(app);
  if (edit) return editHoleTable(app, edit);
  const v = await pickView(app, 'Select the view whose holes to list', MODEL);
  if (!v) return;
  const X = w.xfs.get(v.id);
  if (!X) { toast('That view has no geometry yet', 'warn'); return; }
  const holes = holesOf(app, v).filter((x) => x.endOn);
  if (!holes.length) { toast('That view shows no holes end on (Hole features, round Extrude cuts or tapped threads looked at square)', 'info', 5000); return; }
  const t = { id: did('t'), kind: 'holes', view: v.id, origin: null, at: null, title: 'HOLE TABLE', group: true, places: 3 };
  const st = { stage: 'origin', snap: null, q: null };
  const dlg = new CommandDialog(app, {
    title: 'HOLE TABLE', icon: 'dw-hole-table',
    onOK: async () => {
      if (!t.origin) { dlg.message('Click the origin point (X0 Y0) on the view', 'info'); return false; }
      if (!t.at) { dlg.message('Click where the table goes', 'info'); return false; }
      w.endTool();
      await w.edit('Hole table', (d, s) => { s.tables.push(t); }, { recompute: false });
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const title = dlg.text('title', 'Title', t.title);
  const group = dlg.check('group', 'Group by Size', true);
  const places = dlg.dropdown('places', 'Precision', TOL_PLACES.slice(0, 4).map((n) => ({ value: String(n), label: decText(0, n).replace(/0/g, 'X') })), '3');
  dlg.info(`${holes.length} hole${holes.length === 1 ? '' : 's'} in the view, tagged A1, A2 ... (a letter for each size).`);
  dlg.onChange(() => { t.title = title.value; t.group = group.value; t.places = Number(places.value); w.renderOverlay(); });
  w.startTool({
    id: 'dw.holeTable', hint: 'Click the origin (X0 Y0): a corner or a hole of the view',
    move: (q) => { st.q = q; if (st.stage === 'origin') st.snap = w.snapAt(q, { kinds: new Set(['point', 'circle']), view: v.id }); },
    down: (q) => {
      if (st.stage === 'origin') { t.origin = st.snap ? [...(st.snap.c || st.snap.p)] : X.U(q); st.snap = null; st.stage = 'place'; w.hint('Click where the table goes (its top-left corner), then OK'); return; }
      t.at = q; w.hint('Click again to move it, or OK');
    },
    overlay: () => {
      let out = st.snap ? w.snapMarkup(st.snap) : '';
      if (st.stage !== 'place') return out;
      const { rows } = holeTableRows(t, holes);
      const at = t.at || st.q;
      if (!at) return out;
      const sz = tableSize({ title: t.title, columns: HOLE_COLUMNS, rows, rowH: 0.22 });
      out += `<rect x="${f4(at[0])}" y="${f4(at[1])}" width="${f4(sz.w)}" height="${f4(sz.h)}" fill="rgba(47,143,216,.08)" stroke="#2f8fd8" stroke-width="0.012"/>`;
      const q = X.P(t.origin);
      out += `<circle cx="${f4(q[0])}" cy="${f4(q[1])}" r="0.06" fill="none" stroke="#d9822b" stroke-width="0.012"/>`;
      return out;
    },
    escape: () => { if (st.stage === 'place') { st.stage = 'origin'; t.origin = null; t.at = null; w.hint('Click the origin (X0 Y0): a corner or a hole of the view'); return true; } return false; },
    cancel: () => dlg.close(true),
  });
}

function editHoleTable(app, t) {
  const w = ws(app);
  // the drawing's EDIT window (as Edit Dimension and Edit View)
  const form = new EditRows();
  const title = form.text('title', 'Title', t.title ?? 'HOLE TABLE');
  const group = form.check('group', 'Group by Size', t.group !== false);
  const places = form.dropdown('places', 'Precision', TOL_PLACES.slice(0, 4).map((n) => ({ value: String(n), label: decText(0, n).replace(/0/g, 'X') })), String(t.places || 3));
  modal({
    title: 'EDIT HOLE TABLE', width: 420, body: form.el,
    buttons: [
      { label: 'OK', primary: true, action: () => w.edit('Edit hole table', () => { t.title = title.value; t.group = group.value; t.places = Number(places.value); }, { recompute: false }) },
      { label: 'Cancel' },
    ],
  });
}

// ======================================================================== fields
/** An Insert Field row for a text box (Text, Leader): a pick puts {FIELD} where the caret is. */
export function fieldRow(ta) {
  const sel = h('select', { class: 'inp' }, h('option', { value: '' }, 'Insert a field…'), ...FIELDS.map((f) => h('option', { value: f.key, title: f.tip }, f.label)));
  sel.onchange = () => {
    if (!sel.value) return;
    const tok = `{${sel.value}}`;
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
    ta.value = ta.value.slice(0, a) + tok + ta.value.slice(b);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = a + tok.length;
    sel.value = '';
  };
  return h('div', { class: 'drow' }, h('label', null, 'Field'), sel);
}

// ======================================================================== the commands
const hasModelView = (app) => inDrawing(app) && !!ws(app)?.sheet?.views.some(MODEL);
export const SHOP_COMMANDS = [
  dcmd('dv.aux', 'Auxiliary View', 'dw-aux-view', (app) => auxViewCmd(app), { enabled: hasModelView, tip: 'A view square to an edge picked in a view: it shows a slanted face true size, lined up with its parent. Grayed on a sheet with no view of the model.' }),
  dcmd('dv.break', 'Break View', 'dw-break-view', (app, a) => breakViewCmd(app, a || {}), { enabled: hasModelView, tip: 'Take a stretch out of a long part\'s view and close it up, with break lines: dimensions across it still read the true length. Grayed on a sheet with no view of the model.' }),
  dcmd('dv.cropView', 'Crop View', 'dw-crop-view', (app, a) => cropViewCmd(app, a || {}), { enabled: hasModelView, tip: 'Show only the part of a view inside a rectangle, circle or outline you draw on it. Grayed on a sheet with no view of the model.' }),
  dcmd('dv.exploded', 'Exploded View', 'dw-exploded-view', (app) => explodedViewCmd(app), { enabled: (app) => inDrawing(app) && !!app.exploder?.has?.(), tip: 'A view of the design pulled apart as its Explode sets it, with trails back to where each part goes. Grayed until the design has an exploded arrangement (Explode in DESIGN).' }),
  dcmd('dw.tolerance', 'Tolerance', 'dw-tolerance', (app) => toleranceCmd(app), { tip: 'A tolerance on the picked dimensions: ±, + and - of its own, limits, basic, reference or a fit (H7/g6, RC5).' }),
  dcmd('dw.fcf', 'Feature Control Frame', 'dw-fcf', (app) => symbolCmd(app, 'fcf'), { tip: 'A geometric tolerance: its characteristic, tolerance zone and modifiers, up to three datums, on a leader, under a dimension or free.' }),
  dcmd('dw.datum', 'Datum Identifier', 'dw-datum', (app) => symbolCmd(app, 'datum'), { tip: 'A datum feature symbol (its letter in a box on a filled triangle) on an edge, or on a dimension for a feature of size.' }),
  dcmd('dw.surface', 'Surface Texture', 'dw-surface', (app) => symbolCmd(app, 'surface'), { tip: 'The surface finish symbol: basic, material removal required or prohibited, with its roughness, method and lay.' }),
  dcmd('dw.edgeSym', 'Edge Symbol', 'dw-edge-symbol', (app) => symbolCmd(app, 'edge'), { tip: 'How an edge is to be left: a burr allowed (+), the edge broken (-) or either (±), with its size.' }),
  dcmd('dw.weld', 'Weld Symbol', 'dw-weld', (app) => symbolCmd(app, 'weld'), { tip: 'A weld symbol on its reference line and arrow: fillet, groove, plug, spot or seam welds on the arrow side, the other side or both, their sizes, lengths and pitch, all around, field weld, contour and finish, and the tail.' }),
  dcmd('dw.holeNote', 'Hole and Thread Note', 'dw-hole-note', (app) => symbolCmd(app, 'holenote'), { tip: 'Click a hole: a note of its size, depth, counterbore or countersink and thread, read from the hole and kept up to date.' }),
  dcmd('dw.chamferNote', 'Chamfer Note', 'dw-chamfer-note', (app) => symbolCmd(app, 'chamfer'), { tip: 'Click a chamfer\'s line in a view: its size as distance x angle or distance x distance.' }),
  dcmd('dw.holeTable', 'Hole Table', 'dw-hole-table', (app) => holeTableCmd(app), { enabled: hasModelView, tip: 'Every hole a view shows end on, tagged A1, A2 ... with its X and Y from an origin you click, its size, depth and thread, grouped by size. Grayed on a sheet with no view of the model.' }),
];

