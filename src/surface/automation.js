// (0.113.0 c118f) AI control of the analyses: the surface_analysis tool (its schema in automation/tools.js). The
// surface steps themselves go through add_feature / edit_feature like every other step (their dialogs' input ids).
import { Automation } from '../automation/api.js';
import { resolveItems } from '../automation/refs.js';
import { uid } from '../core/events.js';
import { ANALYSES, DEFAULT_OPTS, analysesOf, setShown } from './analysis.js';

const TYPES = { zebra: 'zebra', curvature: 'curvature', curvature_map: 'curvature', comb: 'comb', curvature_comb: 'comb', draft: 'draft', iso: 'iso', isocurve: 'iso', min_radius: 'minRadius', minimum_radius: 'minRadius' };
const AXES = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
const err = (m) => { throw Object.assign(new Error(m), { userInput: true }); };
const typeWord = (t) => Object.entries(TYPES).find(([, v]) => v === t)?.[0] || t;

function findAnalysis(app, name) {
  const k = String(name || '').toLowerCase();
  const a = analysesOf(app.doc).find((x) => x.id === name || x.name.toLowerCase() === k);
  if (!a) err(`No analysis named "${name}" (action "list" lists them)`);
  return a;
}
function row(app, a) {
  const bodyName = (id) => app.doc.bodyState(id)?.name || id;
  return { name: a.name, type: typeWord(a.type), visible: a.visible !== false, ...(a.bodies ? { bodies: a.bodies.map(bodyName) } : {}), ...(a.edges?.length ? { edges: a.edges.length } : {}), ...(a.curves?.length ? { curves: a.curves.length } : {}), options: a.opts || {} };
}
/**
 * The options in the words the tool takes, over `base` (an edit keeps every option it is not given; an add starts from
 * the defaults). 0.116.0 m116: a number outside what the dialog allows is refused with the range (was quietly clamped:
 * a draft angle of 95 became 89, 500 isocurves 50), and an edit no longer puts back the defaults of options not given.
 */
function optsOf(type, o = {}, base = DEFAULT_OPTS[type]) {
  const out = { ...DEFAULT_OPTS[type], ...(base || {}) };
  const num = (k, v, lo, hi) => {
    if (v === undefined) return undefined;
    if (typeof v !== 'number' && !(typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v))) err(`options.${k}: a number from ${lo} to ${hi}`);
    const x = +v;
    if (!Number.isFinite(x) || x < lo || x > hi) err(`options.${k}: ${lo} to ${hi} (got ${v})`);
    return x;
  };
  const pick = (k, v, list) => { if (v === undefined) return undefined; const x = String(v).toLowerCase(); if (!list.includes(x)) err(`options.${k}: one of ${list.join(', ')} (got ${v})`); return x; };
  const set = (k, v) => { if (v !== undefined) out[k] = v; };
  if (type === 'zebra') { set('dir', pick('direction', o.direction, ['horizontal', 'vertical'])); set('density', num('density', o.density, 1, 200)); if (o.lock !== undefined) out.lock = !!o.lock; }
  if (type === 'curvature') { set('kind', pick('kind', o.kind, ['max', 'gaussian', 'mean'])); set('radius', num('radius', o.radius, 0, 1e6)); }
  if (type === 'comb') { set('density', num('density', o.density, 4, 400)); set('scale', num('scale', o.scale, 0.01, 100)); }
  if (type === 'draft') {
    set('angle', num('angle', o.angle, 0, 89));
    if (o.pull !== undefined) { const d = AXES[String(o.pull).toUpperCase()]; if (!d) err('options.pull: one of +X, -X, +Y, -Y, +Z, -Z'); out.pull = { d }; }
    if (!out.pull) out.pull = { d: [0, 0, 1] };
  }
  if (type === 'iso') { set('nu', num('u', o.u, 0, 50)); set('nv', num('v', o.v, 0, 50)); set('dir', pick('direction', o.direction, ['u', 'v', 'both'])); }
  if (type === 'minRadius') { set('radius', num('radius', o.radius, 0, 1e6)); }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

/**
 * surface_analysis: action "list" (default) the design's analyses; "add" one (type, bodies or edges / curves,
 * options) as one undo step, shown; "edit" its options or picks; "show" / "hide" (the browser's eye, no undo step);
 * "delete". For curvature and min_radius the answer also gives the tightest radius found on each body.
 */
export { optsOf as analysisOpts }; // (0.116.0 m116: Node-tested)
Automation.prototype.surface_analysis = async function ({ action = 'list', type, name, bodies, edges, curves, options = {} } = {}) {
  const app = this.app;
  if (action === 'list') return { analyses: analysesOf(app.doc).map((a) => row(app, a)) };
  if (action === 'show' || action === 'hide') { const a = findAnalysis(app, name); setShown(app, [a.id], action === 'show'); return { analysis: row(app, a) }; }
  if (action === 'delete') {
    const a = findAnalysis(app, name);
    app.editState(`Delete ${a.name}`, (doc) => { doc.data.analyses = analysesOf(doc).filter((x) => x.id !== a.id); });
    return { deleted: a.name };
  }
  if (action !== 'add' && action !== 'edit') err('action: list, add, edit, show, hide or delete');
  const was = action === 'edit' ? findAnalysis(app, name) : null;
  const t = was ? was.type : TYPES[String(type || '').toLowerCase()];
  if (!t) err('type: zebra, curvature, comb, draft, iso or min_radius');
  const rec = { type: t, visible: true, opts: optsOf(t, options || {}, was ? was.opts : DEFAULT_OPTS[t]) };
  if (ANALYSES[t].what === 'curves') {
    rec.edges = was?.edges || []; rec.curves = was?.curves || [];
    if (edges !== undefined) {
      const items = await resolveItems(app, edges, { accept: new Set(['edge']), what: 'edges' });
      rec.edges = [];
      for (const it of items) rec.edges.push(await app.refFor(it, app.doc.marker - 1));
    }
    if (curves !== undefined) rec.curves = (await resolveItems(app, curves, { accept: new Set(['sketchCurve']), what: 'curves' })).filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id }));
    if (!rec.edges.length && !rec.curves.length) err('edges or curves: what to draw the comb on');
  } else {
    rec.bodies = was?.bodies || [];
    if (bodies !== undefined) rec.bodies = [...new Set((await resolveItems(app, bodies, { accept: new Set(['body']), what: 'bodies' })).map((i) => i.bodyId).filter(Boolean))];
    if (!rec.bodies.length) err('bodies: the bodies to analyze');
  }
  let made;
  app.editState(was ? `Edit ${was.name}` : ANALYSES[t].label, (doc) => {
    if (!Array.isArray(doc.data.analyses)) doc.data.analyses = [];
    const list = doc.data.analyses;
    if (was) { const k = list.findIndex((a) => a.id === was.id); made = { ...list[k], ...rec, id: was.id, name: was.name }; list[k] = made; }
    else {
      const base = ANALYSES[t].label.replace(/\s+Analysis$/, '').replace(/\s+/g, '');
      let n = 1; while (list.some((a) => a.name === `${base}${n}`)) n++;
      made = { ...rec, id: uid('an'), name: `${base}${n}` };
      list.push(made);
    }
  });
  const out = { analysis: row(app, made) };
  if (t === 'curvature' || t === 'minRadius') {
    out.min_radius = [];
    for (const id of rec.bodies) {
      try {
        const r = await app.kernel.call('surfaceAnalysis', { index: app.doc.marker - 1, what: 'minRadius', bodyId: id });
        out.min_radius.push({ body: app.doc.bodyState(id)?.name || id, radius: r.minRadius ? +r.minRadius.r.toFixed(6) : null, at: r.minRadius ? r.minRadius.at.map((x) => +x.toFixed(4)) : null, ...(r.minRadius ? {} : { note: 'every face is flat' }) });
      } catch (e) { out.min_radius.push({ body: app.doc.bodyState(id)?.name || id, error: e.message }); }
    }
  }
  return out;
};
