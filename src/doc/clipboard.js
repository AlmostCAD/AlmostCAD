// Copy and Paste between designs (round 9, after SolidCraft's): Ctrl+C on bodies or components keeps the timeline steps
// that make them (with their sketches, construction, parameters, inserted files, sheet metal rules, names, physical
// materials and appearances); Ctrl+V puts those steps at the end of this design's timeline (or another design's), each
// with a new id, so the copy is a design of its own steps that can be edited like the first.
//
// Pure (DOM-free, Node-tested): copyClip reads plain data the app hands it, pasteClip changes a Doc's plain data, and
// extrasOf says what a paste made that was not copied.
//
// Which steps (copyClip): walking the timeline back from the end, a step is kept when it made or changed a body that is
// needed, or when a kept step uses it; a kept step's own references (any id of a step, a body or a component written in
// it: a sketch, a profile, a face's body, the component it is in) are needed in turn, and so are the bodies it took up
// (a Combine's tools). The bodies needed at the start are the ones picked, the ones in the picked components and the
// ones riding on them (anchors: Move/Copy's copies bring them too). Nothing is cut out of a kept step (a Move of three
// bodies keeps all three: what rides on what depends on it), so a step can also make a body nobody picked: extrasOf
// lists those, and the app takes them away again with one Remove step after the paste, in the same undo step.
import { Doc } from './document.js';
import { references, substituteParam } from '../core/expr.js';
import { uid as makeUid, clone } from '../core/events.js';

export const CLIP_KIND = 'almostcad-design-clip';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** One pattern for a set of ids, each a whole word (ids are letters, digits and _; bodies add : ~ and components #). */
export function idPattern(ids) {
  const list = [...ids].filter(Boolean).sort((a, b) => b.length - a.length).map(esc);
  return list.length ? new RegExp(`(?<![A-Za-z0-9_.])(${list.join('|')})(?![A-Za-z0-9_])`, 'g') : null;
}

// The steps that cut or join whatever bodies they reach when no bodies are picked for them (f.targets, the kernel's
// applyOp / candidateTargets): a hole, rib and web always; the others with a cut, join or intersect operation.
const REACH_TYPES = new Set(['extrude', 'revolve', 'sweep', 'loft', 'primitive', 'coil', 'pipe', 'sphere', 'torus', 'thicken', 'boundaryFill', 'smFlange', 'smContour']);
/** True when step f takes what it reaches: no bodies picked for it, and a hole, rib or web, or a cut / join / intersect. */
function reachesAny(f) {
  if (Array.isArray(f.targets) && f.targets.length) return false;
  if (f.type === 'hole' || f.type === 'rib' || f.type === 'web') return true;
  return REACH_TYPES.has(f.type) && ['cut', 'join', 'intersect'].includes(f.op);
}

/** Every string inside a value (deep). */
function strings(o, out = []) {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) for (const v of o) strings(v, out);
  else if (o && typeof o === 'object') for (const v of Object.values(o)) strings(v, out);
  return out;
}

/** The parameter names a feature uses, and the ones their expressions use (deep), in the design's params. */
function paramClosure(params, feats) {
  const out = new Set();
  const add = (n) => {
    if (out.has(n) || !Object.hasOwn(params, n)) return;
    out.add(n);
    let refs = [];
    try { refs = references(params[n].expr); } catch { /* a bad expression keeps its text */ }
    for (const r of refs) add(r);
  };
  for (const f of feats) for (const n of Doc.featureParams(f)) add(n);
  return out;
}

/** Rename parameter references inside a feature (the keys Doc.featureParams reads). */
function renameFeatureParams(f, map) {
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v === 'string' && (k === 'param' || k.endsWith('Param'))) { if (map.has(v)) o[k] = map.get(v); }
      else if (k === 'dims' && v && typeof v === 'object' && !Array.isArray(v)) { for (const d of Object.keys(v)) if (typeof v[d] === 'string' && map.has(v[d])) v[d] = map.get(v[d]); }
      else if (v && typeof v === 'object') walk(v);
    }
  };
  walk(f);
}

/** Rename parameters in an expression, all at once (a -> b and b -> c never chain). */
function renameExpr(expr, map) {
  let s = String(expr ?? '');
  const tmp = new Map();
  let k = 0;
  for (const [a] of map) { const t = `zzclip${k++}x`; tmp.set(t, map.get(a)); s = substituteParam(s, a, t); }
  for (const [t, b] of tmp) s = substituteParam(s, t, b);
  return s;
}

/**
 * What Ctrl+C keeps. src:
 *   data      the design's plain data (doc.data): features, marker, params, bodies, comps, appearances, sheetRules ...
 *   assets    Map key -> text (doc.assets)
 *   status    Map feature id -> {status, result: {created, modified, removed}} (the regenerator's)
 *   bodies    [{id, comp, anchor}] the bodies there are now (the last rebuild's list)
 *   comps     [{id, parent}] the components there are now
 *   pick      {bodies: [ids], comps: [ids]}
 *   look      {appearance(bodyId) -> {id, source, at} | null, material(bodyId) -> id | null, record(id) -> record | null}
 *   sheet     {types: Set of sheet metal feature types, activeRule: rule id}
 *   name      the design's name; compName(id) -> a component's name as shown (optional)
 * -> the clip, or {error} when nothing picked can be copied.
 */
export function copyClip(src) {
  const { data, status } = src;
  const active = data.features.slice(0, data.marker).filter((f) => !f.suppressed);
  const fids = new Set(active.map((f) => f.id));
  const fidRe = idPattern(fids);
  const bodyNow = new Map((src.bodies || []).map((b) => [b.id, b]));
  const compParent = new Map((src.comps || []).map((c) => [c.id, c.parent || null]));
  // every body id a step made (a reference to one names it exactly)
  const known = new Set(bodyNow.keys());
  for (const f of active) for (const id of status.get(f.id)?.result?.created || []) known.add(id);

  // the components picked, with the ones inside them; their bodies; what rides on them
  const keepComps = new Set((src.pick?.comps || []).filter((c) => compParent.has(c)));
  for (let grew = true; grew;) { grew = false; for (const [c, p] of compParent) if (!keepComps.has(c) && keepComps.has(p)) { keepComps.add(c); grew = true; } }
  const keep = new Set((src.pick?.bodies || []).filter((b) => bodyNow.has(b)));
  for (const b of bodyNow.values()) if (b.comp && keepComps.has(b.comp)) keep.add(b.id);
  for (let grew = true; grew;) { grew = false; for (const b of bodyNow.values()) if (!keep.has(b.id) && b.anchor && keep.has(b.anchor)) { keep.add(b.id); grew = true; } }
  if (!keep.size && !keepComps.size) return { error: 'Pick bodies or components to copy' };
  // the components they sit in come along (a body is pasted in its component)
  const up = (c) => { for (let g = 0; c && g < 64; c = compParent.get(c) ?? null, g++) keepComps.add(c); };
  for (const b of keep) up(bodyNow.get(b)?.comp || null);
  for (const c of [...keepComps]) up(compParent.get(c) ?? null);

  // the steps, walking back
  const need = new Set(keep);
  const needF = new Set([...keepComps].map((c) => c.split('#')[0]));
  const kept = [];
  const viaCopies = [];
  for (let i = active.length - 1; i >= 0; i--) {
    const f = active[i];
    const r = status.get(f.id)?.result || {};
    const touched = [...(r.created || []), ...(r.modified || [])];
    if (!needF.has(f.id) && !touched.some((b) => need.has(b))) continue;
    // a change made on a linked copy of what is copied (#88) was made where that copy stood: made again by a paste it
    // would miss the pasted part (and reach what stands there): left out, and said
    if (r.through?.length && !needF.has(f.id)) { viaCopies.unshift(f.id); continue; }
    kept.push(f);
    for (const b of r.removed || []) need.add(b);           // what it took up (a Combine's tools, a joined body)
    // (0.118.0 B8x) a cut or join that took whatever it reached: the bodies it reached come too (it is pinned to them
    // below), so pasted it changes only their copies, never what stands where it lands (a hole pasted under bolts
    // standing in its holes cut every bolt in two)
    if (reachesAny(f)) for (const b of r.modified || []) need.add(b);
    for (const s of strings(f)) {
      if (known.has(s)) need.add(s);
      if (fidRe) for (const m of s.matchAll(fidRe)) if (m[1] !== f.id) needF.add(m[1]);
    }
  }
  if (!kept.length) return { error: 'Nothing picked is made by a step of this design' };
  kept.reverse();
  const steps = kept.map((f) => {
    const g = clone(f);
    if (reachesAny(f)) {
      const r = status.get(f.id)?.result || {};
      const reached = [...new Set([...(r.modified || []), ...(r.removed || [])])];
      if (reached.length) g.targets = reached;
    }
    return g;
  });
  // sheet metal steps keep the rule they were made with (this design's active one when they name none)
  const ruleIds = new Set();
  for (const f of steps) {
    if (src.sheet?.types?.has(f.type) && !f.rule && src.sheet.activeRule) f.rule = src.sheet.activeRule;
    if (f.rule) ruleIds.add(f.rule);
  }
  const rules = (Array.isArray(data.sheetRules) ? data.sheetRules : []).filter((r) => ruleIds.has(r.id)).map(clone);
  // parameters
  const params = {};
  for (const n of paramClosure(data.params || {}, steps)) params[n] = clone(data.params[n]);
  // inserted files
  const assets = {};
  for (const f of steps) if (f.asset && src.assets?.has(f.asset)) assets[f.asset] = src.assets.get(f.asset);
  // what each kept body is called and how it looks: its own state, its material and appearance as shown (one it took
  // from its component, the design or the body it was copied from is set on it, so it looks the same pasted)
  const look = src.look || {};
  const bodies = {}, appearances = {};
  const record = (id) => { if (id && !appearances[id]) { const rec = look.record?.(id); if (rec) appearances[id] = clone(rec); } };
  for (const id of keep) {
    const st = clone(data.bodies?.[id] || {});
    if (st.name && st.autoName === st.name) { delete st.name; delete st.autoName; delete st.autoHint; }
    const mat = look.material?.(id);
    if (mat && !st.material) st.material = mat;
    const ap = look.appearance?.(id);
    if (ap && ap.source !== 'default' && !(ap.source === 'body' && ap.at === id)) st.appearance = ap.id;
    record(st.appearance);
    for (const fa of st.faceAppearances || []) record(fa.appearance);
    bodies[id] = st;
  }
  const comps = {};
  for (const c of keepComps) { if (data.comps?.[c]) { comps[c] = clone(data.comps[c]); record(comps[c].appearance); } }
  // flat patterns of kept sheet bodies; the eyes of kept sketches and planes
  const flat = {};
  for (const [k, v] of Object.entries(data.flatPatterns || {})) if (keep.has(v?.body) || keep.has(k)) flat[k] = clone(v);
  const keptIds = new Set(steps.map((f) => f.id));
  const keptRe = idPattern(keptIds);
  const vis = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => keptRe && new RegExp(keptRe.source).test(k)));
  return {
    kind: CLIP_KIND,
    from: src.name || '',
    steps, params, assets, rules, appearances, bodies, comps, flat,
    sketchVis: vis(data.sketchVis), planeVis: vis(data.planeVis),
    keepBodies: [...keep], keepComps: [...keepComps], viaCopies,
    pickBodies: (src.pick?.bodies || []).filter((b) => keep.has(b)), pickComps: (src.pick?.comps || []).filter((c) => keepComps.has(c)),
    names: { bodies: [...keep].map((b) => data.bodies?.[b]?.name).filter(Boolean), comps: (src.pick?.comps || []).map((c) => src.compName?.(c) || data.comps?.[c]?.name || null).filter(Boolean) },
  };
}

/**
 * Ctrl+V: the clip's steps at the end of `doc`'s timeline (at its marker), with new ids; parameters (model ones get new
 * d-names; a user one of the same name and value is shared, one of another value is renamed name_2 ...), files, rules,
 * appearances and the bodies' / components' state go with them. A step that was at the top level goes in `activeComp`
 * (it pastes into the active component). Changes doc.data (run it inside the app's commit). -> {fids (old -> new),
 * bodies, comps, pickBodies, pickComps (new ids), first (the index of the first pasted step), count}.
 */
export function pasteClip(doc, clip, { activeComp = null, uid = makeUid, shareUser = true } = {}) {
  if (!clip || clip.kind !== CLIP_KIND || !clip.steps?.length) throw new Error('Nothing to paste: pick bodies or components and press Ctrl+C first');
  const d = doc.data;
  // parameters: names for this design
  const pmap = new Map();
  for (const [n, p] of Object.entries(clip.params || {})) {
    if (p.user) {
      const mine = doc.param(n);
      if (!mine) { pmap.set(n, n); continue; }
      // (0.113.0 c114c: an inserted configured design shares nothing - each instance switches its own: shareUser false)
      if (shareUser && mine.user && String(mine.expr) === String(p.expr) && (mine.kind || 'length') === (p.kind || 'length')) { pmap.set(n, n); continue; }
      let k = 2; while (doc.param(`${n}_${k}`) || [...pmap.values()].includes(`${n}_${k}`)) k++;
      pmap.set(n, `${n}_${k}`);
    } else {
      let nm; do { d.paramSeq = (d.paramSeq || 0) + 1; nm = `d${d.paramSeq}`; } while (doc.param(nm));
      pmap.set(n, nm);
    }
  }
  // new ids for the steps: everything they made follows (bodies <id>, <id>~n, <id>:<body>, components <id>#k)
  const fids = new Map(clip.steps.map((f) => [f.id, uid(String(f.id).split('_')[0] || f.type || 'f')]));
  const re = idPattern(fids.keys());
  const moved = { steps: clip.steps, bodies: clip.bodies, comps: clip.comps, flat: clip.flat, sketchVis: clip.sketchVis, planeVis: clip.planeVis, keepBodies: clip.keepBodies, keepComps: clip.keepComps, pickBodies: clip.pickBodies, pickComps: clip.pickComps, owners: Object.fromEntries(Object.entries(clip.params || {}).map(([n, p]) => [n, p.owner ?? null])) };
  const t = JSON.parse(JSON.stringify(moved).replace(re, (m) => fids.get(m)));
  const first = d.marker;
  for (const f of t.steps) {
    renameFeatureParams(f, pmap);
    // its name in this design's numbering (Extrude3, Sketch2 ...); a name typed by hand stays
    const m = /^(.*?)(\d+)$/.exec(f.name || '');
    if (m && m[1]) f.name = doc.nextName(m[1]);
    if (activeComp) {
      if (!f.comp) f.comp = activeComp;
      if (f.type === 'component' && f.parent === null) f.parent = activeComp;
    }
    doc.addFeature(f);
  }
  for (const [n, p] of Object.entries(clip.params || {})) {
    const nm = pmap.get(n);
    if (p.user && doc.param(nm)) continue;           // shared with this design's own
    d.params[nm] = { ...clone(p), expr: renameExpr(p.expr, pmap), owner: t.owners[n] ?? null };
  }
  doc._paramCache = null;
  for (const [k, v] of Object.entries(clip.assets || {})) if (!doc.assets.has(k)) doc.assets.set(k, v);
  if (clip.rules?.length) {
    if (!Array.isArray(d.sheetRules)) d.sheetRules = [];
    for (const r of clip.rules) if (!d.sheetRules.some((x) => x.id === r.id)) d.sheetRules.push(clone(r));
  }
  for (const [id, rec] of Object.entries(clip.appearances || {})) { d.appearances ||= {}; if (!d.appearances[id]) d.appearances[id] = clone(rec); }
  for (const [id, st] of Object.entries(t.bodies || {})) d.bodies[id] = { visible: true, ...st };
  for (const [id, st] of Object.entries(t.comps || {})) { d.comps ||= {}; d.comps[id] = st; }
  for (const [k, v] of Object.entries(t.flat || {})) { d.flatPatterns ||= {}; d.flatPatterns[k] = v; }
  for (const [k, v] of Object.entries(t.sketchVis || {})) { d.sketchVis ||= {}; d.sketchVis[k] = v; }
  for (const [k, v] of Object.entries(t.planeVis || {})) { d.planeVis ||= {}; d.planeVis[k] = v; }
  return { fids, pmap, bodies: t.keepBodies, comps: t.keepComps, pickBodies: t.pickBodies, pickComps: t.pickComps, first, count: t.steps.length };
}

/**
 * What a paste made that was not copied (a kept step that also made another body or component): bodies and components
 * whose ids come from the pasted steps, not kept and not holding anything kept. `bodies` / `comps`: what there is now.
 */
export function extrasOf({ fids, bodies: keepB, comps: keepC }, bodies, comps) {
  const mine = new Set(fids.values());
  const from = (id) => mine.has(String(id).split(/[:~#]/)[0]);
  const keepBodies = new Set(keepB), keepComps = new Set(keepC);
  const parent = new Map(comps.map((c) => [c.id, c.parent || null]));
  const holds = new Set();
  const up = (c) => { for (let g = 0; c && g < 64; c = parent.get(c) ?? null, g++) holds.add(c); };
  for (const b of bodies) if (keepBodies.has(b.id)) up(b.comp || null);
  for (const c of keepComps) up(c);
  const xc = comps.filter((c) => from(c.id) && !keepComps.has(c.id) && !holds.has(c.id)).map((c) => c.id);
  const inX = (c) => { for (let g = 0; c && g < 64; c = parent.get(c) ?? null, g++) if (xc.includes(c)) return true; return false; };
  const xb = bodies.filter((b) => from(b.id) && !keepBodies.has(b.id) && !inX(b.comp || null)).map((b) => b.id);
  return { bodies: xb, comps: xc };
}
