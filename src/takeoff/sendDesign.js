// TAKEOFF > BUILD > Send to Design (0.52.0): the takeoff's duct written into the design as DESIGN's duct fittings
// (todesign.js) - a component for the takeoff, one in it for each duct line, a DESIGN duct feature for each fitting
// (its sizes parameters, as the DUCT tab makes them; placed where TAKEOFF draws it), all one undo step. Sending again
// updates what was sent: a fitting still in the takeoff keeps its id and its parameters' names, so a shop drawing
// made of it keeps it; what is no longer in the takeoff goes, what is new comes in.
//
//   openSendToDesign(ws)              the dialog: what to send (the lines picked / everything built), what was sent
//                                     before (update it / add another copy), what stays in TAKEOFF
//   writeDesign(app, doc, res, opts)  the features into the document (inside app.commit) -> { at, ids }
import { h, toast, modal } from '../ui/dom.js';
import { designFromJob, designId } from './todesign.js';
import { FITTINGS } from '../duct/catalog.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The duct lines picked in TAKEOFF (a fitting picked counts its line; a diffuser's runout goes with its main). */
function pickedRuns(ws) {
  const out = new Set();
  for (const p of ws.mod?.picks || []) {
    if (p.ref?.run) out.add(p.ref.run);
    else if (String(p.key || '').startsWith('run:')) out.add(p.key.slice(4));
  }
  return out;
}

/** A diffuser's runout ('D1#runout') goes where its main goes. */
function withRunouts(job, runs) {
  if (!runs) return null;
  const out = new Set(runs);
  for (const t of job.terminals || []) if (t.feed?.run && runs.has(t.feed.run)) out.add(`${t.tag}#runout`);
  return out;
}

/** A value of a fitting's field as the expression its parameter keeps ("12 in", "45 deg", "5"). */
function exprOf(v, kind) {
  const n = String(+Number(v).toFixed(4));
  return kind === 'angle' ? `${n} deg` : kind === 'count' ? String(Math.round(v)) : `${n} in`;
}

/**
 * The fittings into the document (inside app.commit). replace: what was sent before is updated in place - the duct
 * lines sent now are written again (a fitting still there keeps its id and parameters; one gone goes), the other lines
 * sent before are left as they are; `scope` the lines asked for (null: everything built - a line sent before that is
 * no longer built goes too). Else a new copy beside it. -> { at: the timeline index rebuilt from, ids: all of the
 * takeoff's in the design now, made: what was written now }
 */
export function writeDesign(app, doc, res, { replace = true, name = 'Takeoff duct', scope = null } = {}) {
  const tk = doc.data.takeoff || (doc.data.takeoff = { job: null, count: 0 });
  const prev = replace && tk.design?.lines ? tk.design : null;
  const salt = prev ? (prev.salt || '') : tk.design ? `c${Date.now().toString(36)}` : '';
  // (the first send's ids are the fittings' own - todesign.js's; another copy's are salted)
  const id = (sig) => designId(salt ? `${salt}|${sig}` : sig);
  // what was sent before, line by line (still in the design)
  const was = new Map();
  for (const [run, ids] of Object.entries(prev?.lines || {})) {
    const live = ids.filter((fid) => doc.feature(fid));
    if (live.length) was.set(run, live);
  }
  const topWas = prev?.top && doc.feature(prev.top) ? prev.top : null;
  // written again: the lines sent now; with everything built asked for, every line sent before
  const sending = new Map(res.lines.map((l) => [l.run, l]));
  const rewrite = (run) => sending.has(run) || !scope || scope.has(run);
  const old = new Map();
  for (const [run, ids] of was) if (rewrite(run)) for (const fid of ids) old.set(fid, doc.feature(fid));
  // where they go: where the first of them was (the timeline keeps its order), else at the end of the timeline
  const ours = [...(topWas ? [topWas] : []), ...[...was.values()].flat()];
  let at = doc.marker;
  if (ours.length) at = Math.min(...ours.map((fid) => doc.featureIndex(fid)));
  // all of ours out of the timeline for now (put back in order below; a fitting still sent keeps its parameters)
  const kept = new Map();
  for (const fid of ours) {
    const i = doc.featureIndex(fid);
    if (i < 0) continue;
    kept.set(fid, doc.data.features[i]);
    doc.data.features.splice(i, 1);
    if (i < doc.data.marker) doc.data.marker -= 1;
  }
  // component names stay unique : another component's name gets " (n)"; ours keep theirs
  const mine = new Set(ours.map((fid) => `${fid}#0`));
  const others = new Set((app.components?.() || []).filter((c) => !mine.has(c.id)).map((c) => app.compName(c.id).toLowerCase()));
  const unique = (base) => { let n = base; for (let k = 1; others.has(n.toLowerCase()); k++) n = `${base} (${k})`; others.add(n.toLowerCase()); return n; };
  const nameOf = (fid, base) => kept.get(fid)?.comps?.[0]?.name || unique(base);
  const made = [];
  const lines = {};
  let k = at;
  const put = (f) => { doc.addFeature(f, k++); return f.id; };
  // the takeoff's component, at the top level
  const top = topWas || id('top');
  put(kept.get(top) || { id: top, type: 'component', name: doc.nextName('TakeoffDuct'), parent: null, comp: null, comps: [{ name: nameOf(top, name), bodies: [] }] });
  const lineName = (run) => run.replace(/#runout$/, ' runout');
  const writeLine = (line) => {
    const lid = id(`line|${line.run}`);
    const compId = `${lid}#0`;
    const ids = [put(kept.get(lid) || { id: lid, type: 'component', name: lineName(line.run), parent: `${top}#0`, comp: `${top}#0`, comps: [{ name: nameOf(lid, lineName(line.run)), bodies: [] }] })];
    for (const fit of line.fits) {
      const def = FITTINGS[fit.fit];
      const fid = id(fit.sig);
      const w = old.get(fid);
      const f = { id: fid, type: 'duct', name: w?.type === 'duct' ? w.name : doc.nextName(def.short.replace(/\s+/g, '')), fit: fit.fit, dims: {}, opts: { ...fit.opts }, place: { frame: fit.frame }, roll: 0, comp: compId };
      for (const fl of def.fields) {
        const v = fit.dims[fl.k];
        if (v === undefined) continue;
        const expr = exprOf(v, fl.kind);
        const keep = w?.fit === fit.fit ? w.dims?.[fl.k] : null;
        if (keep && doc.param(keep)) { doc.setParamExpr(keep, expr); f.dims[fl.k] = keep; } else f.dims[fl.k] = doc.newParam(expr, fl.kind === 'count' ? 'count' : fl.kind, fid, `${def.short} ${fl.label}`);
      }
      ids.push(put(f));
      // its body's name: the fitting's mark and size (one renamed in the browser keeps its own)
      const bs = doc.bodyState(fid);
      if (!bs.name || /^[A-Z]+-\d{2,} /.test(bs.name)) bs.name = fit.name;
    }
    made.push(...ids);
    return ids;
  };
  // the lines in the order they were sent before, the new ones after them
  const order = [...was.keys(), ...res.lines.map((l) => l.run).filter((run) => !was.has(run))];
  for (const run of order) {
    if (sending.has(run)) lines[run] = writeLine(sending.get(run));
    else if (!rewrite(run)) {
      // a line sent before and not asked for now: as it was
      lines[run] = was.get(run).map((fid) => put(kept.get(fid)));
    }
  }
  // what is no longer sent: its parameters go with it
  const now = new Set([top, ...Object.values(lines).flat()]);
  for (const fid of kept.keys()) if (!now.has(fid)) doc.dropParamsOwnedBy(fid);
  tk.design = { salt, top, lines };
  return { at, ids: [top, ...Object.values(lines).flat()], made };
}

/** Send what is set: the features written, DESIGN shown with them. */
async function send(ws, res, { replace, scope = null }) {
  const app = ws.app;
  const name = `${(ws.job?.name || 'Takeoff').replace(/\s+/g, ' ').trim()} duct`;
  const busy = toast(`Building ${plural(res.counts.fits, 'fitting')} in DESIGN…`, 'info', 900000);
  let out = null;
  try {
    // where the rebuild starts: where what was sent before starts (an update), else the end of the timeline
    const prev = app.doc.data.takeoff?.design;
    const firstOld = replace && prev ? Math.min(...[prev.top, ...Object.values(prev.lines || {}).flat()].map((fid) => app.doc.featureIndex(fid)).filter((i) => i >= 0)) : Infinity;
    const from = Number.isFinite(firstOld) ? firstOld : app.doc.marker;
    await app.commit('Send to Design', (doc) => { out = writeDesign(app, doc, res, { replace, name, scope }); }, from);
  } catch (e) {
    busy?.remove?.();
    toast(`Send to Design failed: ${e.message}`, 'error', 8000);
    return null;
  }
  busy?.remove?.();
  const bad = out.ids.filter((fid) => app.regen?.status?.get(fid)?.status === 'error');
  await app.setWorkspace('design');
  app.vp?.fitAll?.();
  const fits = res.counts.fits;
  toast(`Sent to DESIGN: ${plural(fits, 'fitting')} in ${plural(res.counts.lines, 'duct line')}${bad.length ? `; ${plural(bad.length, 'fitting')} could not be built (the timeline marks ${bad.length === 1 ? 'it' : 'them'})` : ''}`, bad.length ? 'warn' : 'ok', 7000);
  return { ...out, bad };
}

/** The Send to Design dialog. */
export function openSendToDesign(ws) {
  const app = ws.app;
  if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
  if (!ws.shown) { toast('Nothing built yet: build the takeoff first (BUILD > Build All)', 'info'); return null; }
  ws.endPreview?.();
  const built = new Set(ws.order.slice(0, ws.shown));
  const picked = pickedRuns(ws);
  const make = (runs) => designFromJob(ws.job, { standards: ws.std, built, runs: withRunouts(ws.job, runs) });
  const all = make(null);
  const some = picked.size ? make(picked) : null;
  if (!all.counts.fits) { toast('No duct built to send', 'info'); return null; }
  const prev = app.doc.data.takeoff?.design;
  const sentBefore = Object.values(prev?.lines || {}).flat().filter((fid) => app.doc.feature(fid)).length;
  const sel = (opts, v) => { const s = h('select', { class: 'inp' }, opts.map(([key, t]) => h('option', { value: key }, t))); s.value = v; return s; };
  const words = (r) => `${plural(r.counts.lines, 'duct line')}, ${plural(r.counts.fits, 'fitting')}`;
  const fWhat = sel([...(some ? [['picked', `The duct lines picked (${words(some)})`]] : []), ['all', `Everything built (${words(all)})`]], some ? 'picked' : 'all');
  const fPrev = sentBefore ? sel([['update', 'Update it'], ['copy', 'Keep it, add another copy']], 'update') : null;
  const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
  const joint = (ws.job.jointFromTakeoff ? ws.job.jointIn : ws.std?.jointIn?.value || ws.job.jointIn) || 60;
  const about = h('div', { class: 'sl-hint' });
  const stays = h('div', { class: 'sl-hint' });
  const notMade = h('div', { class: 'sl-hint' });
  const slow = h('div', { class: 'sl-hint' });
  const now = () => (fWhat.value === 'picked' && some ? some : all);
  const sync = () => {
    const r = now();
    about.textContent = `Each duct line becomes a component in DESIGN and each fitting a body of its own: straight duct cut at the joint length (${app.fmtLen ? app.fmtLen(joint) : `${joint}"`}), elbows, transitions, offsets, taps, caps and tees, with the connectors, seam, gauge and material TAKEOFF has for them. DESIGN's DUCT tab edits them and DRAWING makes their shop drawings.`;
    const b = r.bought;
    const list = [b.boxes && plural(b.boxes, 'VAV box', 'VAV boxes'), b.devices && plural(b.devices, 'air device'), b.flex && plural(b.flex, 'flex', 'flex'), b.units && plural(b.units, 'unit'), b.accessories && plural(b.accessories, 'bought damper or connector', 'bought dampers and connectors')].filter(Boolean);
    stays.textContent = list.length ? `Bought, not made, so they stay in TAKEOFF: ${list.join(', ')}.` : '';
    stays.style.display = list.length ? '' : 'none';
    const left = r.left;
    notMade.textContent = left.length ? `DESIGN has no fitting for ${plural(left.length, 'piece')} yet (${left.slice(0, 4).map((x) => `${x.what}: ${x.why}`).join('; ')}${left.length > 4 ? `; and ${left.length - 4} more` : ''}).` : '';
    notMade.style.display = left.length ? '' : 'none';
    slow.textContent = r.counts.fits > 150 ? `${plural(r.counts.fits, 'fitting')} take DESIGN a few minutes to build. Picking a few duct lines first sends just those.` : '';
    slow.style.display = r.counts.fits > 150 ? '' : 'none';
  };
  fWhat.onchange = sync;
  sync();
  modal({
    title: 'SEND TO DESIGN', width: 480,
    body: h('div', { class: 'tk-dlg' },
      row('Send', fWhat, 'The duct lines picked in TAKEOFF (Tab picks a whole line), or every duct line built'),
      ...(fPrev ? [row('Sent before', fPrev, 'Update it: the duct lines sent now are built again from the takeoff (a fitting still in it keeps its body, so its shop drawing keeps it), the other lines sent before stay as they are. Another copy leaves what was sent before alone')] : []),
      about, stays, notMade, slow),
    buttons: [
      { label: 'Send', primary: true, action: () => {
        const r = now();
        const scope = fWhat.value === 'picked' && some ? withRunouts(ws.job, picked) : null;
        setTimeout(() => send(ws, r, { replace: !fPrev || fPrev.value === 'update', scope }), 0);
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
  return { all, some };
}
