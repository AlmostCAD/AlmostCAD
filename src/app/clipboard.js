// Copy and Paste between designs (round 9): the app's side of src/doc/clipboard.js. Ctrl+C keeps what is picked
// (bodies, components; a face or edge picked counts as its body) with the timeline steps that make it; Paste New puts
// those steps at the end of the design open now (this one or another one: the copy outlives File > New and Open) and
// opens Move/Copy on what came in, as Paste does: drag it where it goes, OK, or Esc to leave it where it was.
// Paste (Ctrl+V) of components copied in this design makes linked copies of them (#88, Paste: one Link step
// each, src/kernel/features/links.js), then Move/Copy; bodies, or a copy from another design, paste new.
// Installed onto App.prototype like actions.js.
import { App } from './App.js';
import { uid } from '../core/events.js';
import { toast } from '../ui/dom.js';
import { isIdentity, invertRigid, mulMat } from '../kernel/xform.js';
import { copyClip, pasteClip, extrasOf } from '../doc/clipboard.js';
import { SHEET_RESOLVERS } from '../sheet/resolve.js';
import { activeRuleId } from '../sheet/rules.js';

const P = App.prototype;
const SHEET_TYPES = new Set(Object.keys(SHEET_RESOLVERS));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Copy (and Paste) work in DESIGN's model, with no command open. */
P.canCopy = function () { return this.workspace === 'design' && this.mode === 'model' && !this.command && this.selection.some((s) => s.bodyId || s.kind === 'comp'); };
P.canPaste = function () { return this.workspace === 'design' && this.mode === 'model' && !this.command && !!this.designClip; };

/**
 * What a copy of `items` (selection items; default: what is picked) keeps — the clip, or {error}. A linked copy's
 * component or body (#88) is copied as the component's own history, with the move from where that stands to the copy
 * (`places`: Paste New puts it where the copy was).
 */
P.clipOf = function (items = this.selection) {
  const picked = [...new Set(items.filter((s) => s.kind === 'comp').map((s) => s.comp))];
  const pickedBodies = [...new Set(items.filter((s) => s.kind !== 'comp' && s.bodyId).map((s) => s.bodyId))];
  const doc = this.doc;
  const places = new Map(); // key of the move -> { m, bodies, comps }
  const placeOf = (m, kind, id) => {
    if (!m || isIdentity(m)) return;
    const key = m.map((v) => v.toFixed(9)).join(',');
    if (!places.has(key)) places.set(key, { m, bodies: [], comps: [] });
    places.get(key)[kind].push(id);
  };
  const comps = [], bodies = [];
  for (const c of picked) {
    const def = this.compDef(c);
    if (def !== c) {
      const a = this.compAny(c), b = this.compAny(def);
      if (!a || !b || comps.includes(def)) continue;
      comps.push(def);
      placeOf(mulMat(a.m, invertRigid(b.m)), 'comps', def);
    } else if (!comps.includes(c)) comps.push(c);
  }
  for (const id of pickedBodies) {
    const b = this.bodyById(id);
    const root = b?.mirror?.root || id;
    if (bodies.includes(root)) continue;
    bodies.push(root);
    if (b?.mirror?.T) placeOf(b.mirror.T, 'bodies', root);
  }
  const clip = copyClip({
    data: doc.data, assets: doc.assets, status: this.regen.status,
    // a component's history its copies show but the design no longer does (#88) is copied as well
    bodies: this.bodyAll || this.bodyList || [], comps: this.compAll || this.components(),
    pick: { bodies, comps },
    look: { appearance: (id) => this.appearanceOfBody(id), material: (id) => doc.materialOf(id), record: (id) => this.appearanceSaved(id) },
    sheet: { types: SHEET_TYPES, activeRule: activeRuleId(doc, this.prefs) },
    name: doc.name, compName: (id) => this.compName(id),
  });
  if (clip.error) return clip;
  clip.places = [...places.values()];
  // Paste makes linked copies of components copied here (the ones picked, as they were picked)
  clip.doc = doc;
  clip.linkComps = pickedBodies.length ? [] : picked;
  // what was picked, for Paste New to copy as it is when pasted
  clip.items = [...picked.map((c) => ({ kind: 'comp', comp: c })), ...pickedBodies.map((id) => ({ kind: 'body', bodyId: id }))];
  return clip;
};

/** The components a Paste would make linked copies of (#88): ones copied from this design that are still here. */
P.linkablePicks = function (clip = this.designClip) {
  if (!clip || clip.doc !== this.doc || !clip.linkComps?.length) return [];
  return clip.linkComps.filter((c) => this.compById(c));
};

/** Ctrl+C: what is picked, kept to paste. */
P.copyPicked = function (items = this.selection) {
  if (this.workspace !== 'design' || this.mode !== 'model') return false;
  const clip = this.clipOf(items);
  if (clip.error) { toast(clip.error, 'info', 2500); return false; }
  this.designClip = clip;
  const what = clip.names.comps.length ? clip.names.comps.join(', ') : clip.names.bodies.length <= 2 ? clip.names.bodies.join(', ') : plural(clip.keepBodies.length, 'body', 'bodies');
  toast(`Copied ${what || plural(clip.keepBodies.length, 'body', 'bodies')} (${plural(clip.steps.length, 'step')}): Ctrl+V pastes it here or in another design`, 'info', 3000);
  this.refreshToolbarState();
  return true;
};

/**
 * Ctrl+V (Paste): components copied in this design come in as linked copies of themselves (#88); bodies, or
 * what was copied in another design, as Paste New. parent: the component it goes in (default: the active one).
 */
P.pasteClip = async function ({ move = true, parent } = {}) {
  const comps = this.linkablePicks();
  if (comps.length) return this.pasteLinked({ move, parent, comps });
  return this.pasteNew({ move, parent });
};

/**
 * Paste (linked, #88): one Link step per copied component — another occurrence of it, numbered after the ones it has
 * (":2", ":3" ...), at the copied one's place, in `parent` (default: the active component) — one undo step; then
 * Move/Copy on the copies. -> { comps: the new copies' ids } or null.
 */
P.pasteLinked = async function ({ move = true, parent, comps = this.linkablePicks() } = {}) {
  if (!comps.length) return null;
  if (this.command) await this.cancelCommand();
  if (this.mode !== 'model') return null;
  const into = parent !== undefined ? parent : (this.doc.activeComp || null);
  if (into && this.isLinkedCopy(into)) { toast(`${this.compLabel(into)} is a linked copy: paste into ${this.compLabel(this.compDef(into))} (its copies follow), or into another component`, 'info', 4500); return null; }
  const inside = comps.filter((c) => into && (this.compSubtree(this.compDef(c)).has(into) || this.compSubtree(c).has(into)));
  if (inside.length) { toast(`A linked copy of ${this.compName(inside[0])} cannot go inside ${this.compName(inside[0])} itself`, 'info', 4000); return null; }
  const made = [];
  const numbers = new Map();
  await this.commit('Paste', (doc) => {
    for (const c of comps) {
      const def = this.compDef(c);
      if (!numbers.has(def)) numbers.set(def, Math.max(1, ...doc.features.filter((f) => f.type === 'link' && f.def === def).map((f) => Number(f.n) || 2)));
      const n = numbers.get(def) + 1;
      numbers.set(def, n);
      const f = doc.addFeature({ id: uid('link'), type: 'link', name: `${this.compName(c)}:${n}`, of: c, def, n, parent: into, comp: into });
      made.push(`${f.id}#0`);
    }
  }, this.doc.marker);
  const have = made.filter((c) => this.compById(c));
  const bad = made.length - have.length;
  const names = have.map((c) => this.compLabel(c)).join(', ');
  toast(bad ? `${plural(bad, 'copy', 'copies')} could not be made here: see the timeline` : `Pasted ${names}, linked: a change to one changes every copy. Move it where it goes (OK), or Esc to leave it where it was`, bad ? 'warn' : 'ok', 4500);
  const items = have.map((c) => ({ kind: 'comp', comp: c, key: `comp:${c}` }));
  if (move && items.length && !bad) await this.runWith('move', items);
  else this.setSelection(items);
  return { comps: have };
};

/**
 * Paste New: the copy's steps at the end of this design's timeline, in `parent` (default: the active
 * component), one undo step (with a Remove step for anything a pasted step made that was not copied, and a Move for
 * what was copied off a linked copy: it lands where that copy was); then Move/Copy on what came in. -> the result.
 */
P.pasteNew = async function ({ move = true, parent } = {}) {
  let clip = this.designClip;
  if (!clip) { toast('Nothing to paste: pick bodies or components and press Ctrl+C first', 'info', 3000); return null; }
  // copied in this design: what it is now, as Paste New does (a hole cut or a rename since the copy comes
  // along); copied in another design, or gone from here since: as it was copied
  if (clip.doc === this.doc && clip.items?.length) {
    const still = clip.items.filter((s) => (s.kind === 'comp' ? this.compAny(s.comp) : this.bodyById(s.bodyId)));
    const now = still.length === clip.items.length ? this.clipOf(still) : null;
    if (now && !now.error) clip = now;
    // changes made on its linked copies (#88) were made where each copy stood: its steps cannot make it again, so it
    // comes in as it stands
    if (now && !now.error && now.viaCopies?.length) return this.pasteAsItStands({ move, parent, items: still });
  }
  if (this.command) await this.cancelCommand();
  if (this.mode !== 'model') return null;
  const into = parent !== undefined ? parent : (this.doc.activeComp || null);
  if (into && this.isLinkedCopy(into)) { toast(`${this.compLabel(into)} is a linked copy: paste into ${this.compLabel(this.compDef(into))} (its copies follow), or into another component`, 'info', 4500); return null; }
  let res;
  // names as they show before the paste (a component pasted new beside the one it was copied from gets "<name> (1)",
  // as Paste New does; one from another design keeps its name unless this design has it)
  const names = (clip.keepComps || []).map((c) => (clip.doc === this.doc ? this.compName(c) : clip.comps?.[c]?.name || null));
  await this.commit('Paste', (doc) => {
    res = pasteClip(doc, clip, { activeComp: into });
    const taken = new Set();
    (res.comps || []).forEach((c, k) => {
      const n = names[k];
      if (n && this.compNameTaken(n)) doc.compState(c).name = this.uniqueCompName(n, taken);
    });
  }, this.doc.marker);
  // what a pasted step also made (not copied) goes again, in the same undo step; what was copied off a linked copy
  // goes where that copy stood
  const extra = extrasOf(res, this.bodyList || [], this.components());
  const moves = (clip.places || []).map((p) => ({
    m: p.m,
    bodies: p.bodies.map((id) => res.pickBodies[clip.pickBodies.indexOf(id)]).filter(Boolean),
    comps: p.comps.map((id) => res.pickComps[clip.pickComps.indexOf(id)]).filter(Boolean),
  })).filter((p) => p.bodies.length || p.comps.length);
  if (extra.bodies.length || extra.comps.length || moves.length) {
    const at = this.doc.marker;
    if (extra.bodies.length || extra.comps.length) this.doc.addFeature({ id: uid('remove'), type: 'remove', name: this.doc.nextName('Remove'), bodies: extra.bodies, comps: extra.comps });
    for (const p of moves) {
      if (p.comps.length) this.doc.addFeature({ id: uid('move'), type: 'move', name: this.doc.nextName('Move'), comps: p.comps, bodies: [], m: p.m.slice(), place: true });
      if (p.bodies.length) this.doc.addFeature({ id: uid('move'), type: 'move', name: this.doc.nextName('Move'), bodies: p.bodies, m: p.m.slice(), place: true });
    }
    this.doc.touch('Paste');
    await this.regenerate(at);
  }
  const have = new Set((this.bodyList || []).map((b) => b.id));
  const bodies = res.bodies.filter((id) => have.has(id));
  const steps = this.doc.features.slice(res.first, this.doc.marker);
  const bad = steps.filter((f) => this.regen.status.get(f.id)?.status === 'error').length;
  res.made = bodies;
  res.problems = bad;
  const what = clip.names.comps.length ? clip.names.comps.join(', ') : clip.names.bodies.length && clip.names.bodies.length <= 2 && bodies.length <= 2 ? clip.names.bodies.join(', ') : plural(bodies.length, 'body', 'bodies');
  // copied in another design with changes made on its linked copies (#88): those are not in it
  const left = clip.viaCopies?.length || 0;
  const leftOut = left ? ` ${plural(left, 'change')} made on its linked copies ${left === 1 ? 'is' : 'are'} not in it (${left === 1 ? 'it was' : 'they were'} made where each copy stood).` : '';
  toast(bad ? `Pasted ${what}, but ${plural(bad, 'step')} of it ${bad === 1 ? 'has' : 'have'} a problem here: see the timeline.${leftOut}` : left ? `Pasted ${what}.${leftOut} Move it where it goes (OK), or Esc to leave it where it was` : `Pasted ${what}: move it where it goes (OK), or Esc to leave it where it was`, bad || left ? 'warn' : 'ok', left ? 7000 : 4000);
  // the paste comes in with Move on it
  const items = res.pickComps.length
    ? res.pickComps.filter((c) => this.compById(c)).map((c) => ({ kind: 'comp', comp: c, key: `comp:${c}` }))
    : (res.pickBodies.length ? res.pickBodies : bodies).filter((id) => have.has(id)).map((id) => ({ kind: 'body', bodyId: id }));
  if (move && items.length && !bad) await this.runWith('move', items);
  else this.setSelection(items);
  return res;
};

/**
 * Paste New of what has changes made on its linked copies (#88): each was made where a copy stood, so the steps that
 * made it cannot make it again elsewhere. It comes in as it stands, a separate copy of its own: one Move/Copy step
 * with Create Copy per place (a component as the one its copies show, from where the copy picked stands; a copy's body
 * as its component's body), named "<name> (1)", then in the active component; one undo step; then Move/Copy on it.
 */
P.pasteAsItStands = async function ({ move = true, parent, items }) {
  const into = parent !== undefined ? parent : (this.doc.activeComp || null);
  const groups = new Map(); // where it goes (a matrix, or none) -> { m, comps, bodies }
  const add = (m, kind, id) => {
    const key = m ? m.map((v) => v.toFixed(9)).join(',') : '';
    if (!groups.has(key)) groups.set(key, { m, comps: [], bodies: [] });
    const g = groups.get(key);
    if (!g[kind].includes(id)) g[kind].push(id);
  };
  for (const s of items) {
    if (s.kind === 'comp') {
      const def = this.compDef(s.comp);
      const a = this.compAny(s.comp), b = this.compAny(def);
      const m = def !== s.comp && a && b ? mulMat(a.m, invertRigid(b.m)) : null;
      add(m && !isIdentity(m) ? m : null, 'comps', def);
    } else {
      const b = this.bodyById(s.bodyId);
      const m = b?.mirror?.T;
      add(m && !isIdentity(m) ? m : null, 'bodies', b?.mirror?.root || s.bodyId);
    }
  }
  // the names the copied components get: "<name> (1)" (every component inside one too, as Paste New names them)
  const all = this.compAll || this.components();
  const inside = (id) => { const out = [id]; for (let k = 0; k < out.length; k++) for (const c of all) if ((c.parent || null) === out[k] && !out.includes(c.id)) out.push(c.id); return out; };
  const taken = new Set();
  const tops = [], bodies = [], added = [];
  // the copied bodies called what they are called (a component's bodies by their own names, a body alone "<name> (1)"),
  // as Move/Copy's Create Copy names them; a library part keeps its part name
  const allBodies = this.bodyAll || this.bodyList || [];
  const riders = (ids) => { const out = [...ids]; for (let k = 0; k < out.length; k++) for (const b of allBodies) if (b.anchor === out[k] && !out.includes(b.id)) out.push(b.id); return out; };
  const nameCopies = (doc, fid, ids, keep) => {
    const names = new Set([...this.vp.bodies.keys()].map((id) => (doc.bodyState(id).name || '').toLowerCase()));
    const next = (n) => { let k = 1; while (names.has(`${n} (${k})`.toLowerCase())) k++; const out = `${n} (${k})`; names.add(out.toLowerCase()); return out; };
    for (const id of ids) {
      const st = doc.bodyState(id);
      if (!st.name || (st.autoName === st.name && st.autoHint)) continue;
      const cs = doc.bodyState(`${fid}:${id}`);
      if (!cs.name) cs.name = keep ? st.name : next(st.name);
    }
  };
  await this.commit('Paste', (doc) => {
    for (const g of groups.values()) {
      const place = g.m ? { m: g.m.slice(), place: true } : { translate: [0, 0, 0] };
      if (g.comps.length) {
        const id = uid('move');
        const copyNames = {};
        for (const c of g.comps) for (const x of inside(c)) if (!copyNames[x]) copyNames[x] = this.uniqueCompName(this.compName(x), taken);
        doc.addFeature({ id, type: 'move', name: doc.nextName('Move'), comps: g.comps.slice(), bodies: [], copy: true, copyNames, ...place });
        added.push(id);
        const set = new Set(g.comps.flatMap((c) => inside(c)));
        nameCopies(doc, id, riders(allBodies.filter((b) => b.comp && set.has(b.comp)).map((b) => b.id)), true);
        g.comps.forEach((c, k) => tops.push({ id: `${id}#${k}`, from: c }));
      }
      if (g.bodies.length) {
        const id = uid('move');
        doc.addFeature({ id, type: 'move', name: doc.nextName('Move'), bodies: g.bodies.slice(), copy: true, ...place });
        added.push(id);
        nameCopies(doc, id, riders(g.bodies), false);
        for (const b of g.bodies) bodies.push({ id: `${id}:${b}`, from: b });
      }
    }
    // into the active component (a copy lands beside what it was copied from)
    const compsIn = tops.filter((t) => (this.compAny(t.from)?.parent || null) !== (into || null)).map((t) => t.id);
    const bodiesIn = bodies.filter((t) => (this.bodyById(t.from)?.comp || null) !== (into || null)).map((t) => t.id);
    if (compsIn.length || bodiesIn.length) {
      const id = uid('assign');
      doc.addFeature({ id, type: 'assign', name: doc.nextName('MoveToComponent'), bodies: bodiesIn, ...(compsIn.length ? { comps: compsIn } : {}), to: into || null, comp: null });
      added.push(id);
    }
  }, this.doc.marker);
  const haveC = tops.map((t) => t.id).filter((c) => this.compById(c));
  const haveB = bodies.map((t) => t.id).filter((b) => this.bodyById(b));
  const bad = added.filter((id) => this.regen.status.get(id)?.status === 'error').length;
  const what = haveC.length ? haveC.map((c) => this.compName(c)).join(', ') : plural(haveB.length, 'body', 'bodies');
  toast(bad ? `Pasted ${what}, but it has a problem here: see the timeline` : `Pasted ${what} as it stands, without the steps that made it: some of its changes were made on its linked copies. Move it where it goes (OK), or Esc to leave it where it was`, bad ? 'warn' : 'ok', 6000);
  const picks = haveC.length ? haveC.map((c) => ({ kind: 'comp', comp: c, key: `comp:${c}` })) : haveB.map((id) => ({ kind: 'body', bodyId: id }));
  if (move && picks.length && !bad) await this.runWith('move', picks);
  else this.setSelection(picks);
  return { comps: haveC, bodies: haveB, pickComps: haveC, pickBodies: haveB, asItStands: true };
};
