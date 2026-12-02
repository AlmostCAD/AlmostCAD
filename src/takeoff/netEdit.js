// Edits on the takeoff's fitting net (pure, Node-tested; fittingNet.js): every edit is made on a copy of the net, the
// copy is tidied and checked, and the edit stands only when it adds no problem the net did not have (0.27.0).
//
//   editNet(net, edit, opts)               run `edit(copy, rules)` on a copy -> { ok, net, did, made } | { ok: false, error }
//   replaceFitting(net, spec, opts)        Change Type: a tap made a tee, a tee made a tap, an end made a cap / riser / drop / ..., an elbow's type
//   deleteFitting(net, { id, heal }, opts) take an element out and close up what it leaves
//
// An edit that cannot be made says why in words (`refuse`): the shop reads it in the status line.
import RULES from './fittingModel.json' with { type: 'json' };
import {
  NODE_KINDS, END_KINDS, sub2, add2, mul2, dot2, ref, cloneNet, addEl, conn, link, unlink, linked, removeEl, ducts, ductLen, outDir, posAt, project,
  freeSide, sides, zOf, sameSize, sameZ, around, retypeNodes, chainOf, newLine, renameChain, dropEmptyLines, reverseChain, fittingsFor, inLine,
} from './fittingNet.js';
import { addTap } from './netConvert.js';
import { netProblems, problemKey } from './netCheck.js';

const RAD = Math.PI / 180;
class NetRefusal extends Error {}
const refuse = (why) => {
  throw new NetRefusal(why);
};
const SOFT = new Set(['tap-overlap']);

/**
 * Make an edit on a copy of the net: `edit(copy, rules)` changes it and says what it did ({ did, made }); the copy is
 * tidied (joints named by their straights, every line whole and named once) and checked - only problems the edit
 * ADDS refuse it (the net as it was may have its own). `strict`: a tap that runs into a fitting counts as breaking it.
 * -> { ok: true, net, did, made } | { ok: false, error, problems? }
 */
export function editNet(net, edit, { rules = RULES, strict = true } = {}) {
  const hard = (list) => list.filter((p) => p.sev === 'error' || (strict && SOFT.has(p.code)));
  const before = new Set(hard(netProblems(net, { rules })).map(problemKey));
  const copy = cloneNet(net);
  let res;
  try {
    res = edit(copy, rules) || {};
  } catch (e) {
    if (e instanceof NetRefusal) return { ok: false, error: e.message };
    throw e;
  }
  retypeNodes(copy, null, rules);
  fixLines(copy);
  dropEmptyLines(copy);
  const added = hard(netProblems(copy, { rules })).filter((p) => !before.has(problemKey(p)));
  return added.length
    ? { ok: false, error: added[0].sev === 'error' ? `That would break the takeoff: ${added[0].text}` : `Not done: ${added[0].text} that way (move it clear first)`, problems: added }
    : { ok: true, net: copy, did: res.did || '', made: res.made || [] };
}

// A duct end named by its connector (`D1:b`): the straight, which end, where it is, the way it faces.
function endInfo(net, r) {
  const c = conn(net, r);
  if (!c || c.el.kind !== 'duct' || (c.name !== 'a' && c.name !== 'b')) refuse('Pick the end of a duct');
  const d = c.el;
  return { duct: d, end: c.name, c: r, pos: [d.c[c.name].pos[0], d.c[c.name].pos[1]], z: zOf(d), out: outDir(d, c.name), size: d.size, sys: d.sys, line: d.line };
}
const wordFor = (el) => (el.kind === 'vav' ? el.tag : `${/^[aeiou]/.test(el.kind) ? 'an' : 'a'} ${el.kind}`);

// A straight's end moved to plan point `to`; what is on its side and its accessories keep their places on it.
function moveEnd(net, duct, end, to) {
  const onSides = sides(duct).map(({ name, conn }) => ({ name, xy: posAt(duct, conn) }));
  const accs = (duct.acc || []).map((a) => posAt(duct, a));
  duct.c[end].pos = [to[0], to[1], duct.c[end].pos[2]];
  if (ductLen(duct) < 1e-6) refuse('That leaves a duct with no length');
  for (const { name, xy } of onSides) {
    const p = project(duct, xy);
    if (p.raw < -1e-9 || p.raw > 1 + 1e-9) refuse(`That would cut ${duct.line} short of what is on its side`);
    duct.c[name].t = p.t;
    duct.c[name].off = p.off;
  }
  (duct.acc || []).forEach((a, i) => {
    const p = project(duct, accs[i]);
    if (p.raw < -1e-9 || p.raw > 1 + 1e-9) refuse(`That would cut ${duct.line} short of its ${a.type || 'accessory'}`);
    a.t = p.t;
    a.off = p.off;
  });
}

// A straight cut at t (0..1): the first part stays, the second is returned (what was joined at the far end, what is
// on its side beyond the cut and its accessories go with it).
function cutDuct(net, duct, t, rules) {
  const length = ductLen(duct);
  const min = rules.geometry.minPieceIn;
  if (t * length < min || (1 - t) * length < min) refuse(`Too close to the end of the straight (keep ${min}" each side)`);
  const at = add2(duct.c.a.pos, mul2(sub2(duct.c.b.pos, duct.c.a.pos), t));
  const z = zOf(duct);
  const next = addEl(net, {
    kind: 'duct',
    line: duct.line,
    sys: duct.sys,
    size: structuredClone(duct.size),
    ...(duct.wall ? { wall: duct.wall } : {}),
    c: { a: { pos: [at[0], at[1], z], link: null }, b: { pos: duct.c.b.pos.slice(), link: null } },
  });
  const beyond = unlink(net, ref(duct.id, 'b'));
  if (duct.c.b.x) {
    next.c.b.x = duct.c.b.x;
    delete duct.c.b.x;
  }
  if (beyond) link(net, ref(next.id, 'b'), beyond);
  duct.c.b.pos = [at[0], at[1], z];
  for (const { name, conn } of sides(duct)) {
    if (conn.t > t) {
      const other = unlink(net, ref(duct.id, name));
      delete duct.c[name];
      const taken = freeSide(next);
      next.c[taken] = { side: true, t: (conn.t - t) / (1 - t), off: conn.off, link: null };
      if (other) link(net, ref(next.id, taken), other);
    } else conn.t = conn.t / t;
  }
  if (duct.acc?.length) {
    const keep = [];
    const move = [];
    for (const a of duct.acc) (a.t > t ? move : keep).push(a);
    duct.acc = keep.map((a) => ({ ...a, t: a.t / t }));
    if (move.length) next.acc = move.map((a) => ({ ...a, t: (a.t - t) / (1 - t) }));
    if (!duct.acc.length) delete duct.acc;
  }
  return next;
}

// Two straights with the joint between them made one (`a` stays): what was on their sides and their accessories
// are put back on it where they were in plan.
function closeUp(net, a, node, b) {
  const onSides = [
    ...sides(a).map(({ name, conn }) => ({ from: a, name, xy: posAt(a, conn) })),
    ...sides(b).map(({ name, conn }) => ({ from: b, name, xy: posAt(b, conn) })),
  ];
  const accs = [...(a.acc || []).map((x) => ({ a: x, xy: posAt(a, x) })), ...(b.acc || []).map((x) => ({ a: x, xy: posAt(b, x) }))];
  const others = onSides.map((c) => ({ ...c, other: unlink(net, ref(c.from.id, c.name)) }));
  for (const c of onSides) delete c.from.c[c.name];
  const beyond = unlink(net, ref(b.id, 'b'));
  const endX = b.c.b.x;
  a.c.b.pos = [b.c.b.pos[0], b.c.b.pos[1], a.c.a.pos[2]];
  removeEl(net, node.id);
  removeEl(net, b.id);
  unlink(net, ref(a.id, 'b'));
  if (endX) a.c.b.x = endX;
  else delete a.c.b.x;
  if (beyond) link(net, ref(a.id, 'b'), beyond);
  for (const c of others) {
    const p = project(a, c.xy);
    const name = freeSide(a);
    a.c[name] = { side: true, t: p.t, off: p.off, link: null };
    if (c.other) link(net, ref(a.id, name), c.other);
  }
  if (accs.length) {
    a.acc = accs.map(({ a: x, xy }) => {
      const p = project(a, xy);
      return { ...x, t: p.t, off: p.off };
    });
  } else delete a.acc;
  return a;
}

// Every line one whole chain with a name of its own: a line cut in two keeps its name on the part with the lowest
// ducts and the rest are lettered (D4 -> D4b); a line a chain was named for that has no record gets one.
function fixLines(net) {
  const seen = new Set();
  const all = [];
  for (const d of ducts(net)) {
    if (seen.has(d.id)) continue;
    const ch = chainOf(net, d);
    ch.ducts.forEach((x) => seen.add(x.id));
    all.push(ch);
  }
  for (const ch of all) {
    const line = ch.ducts[0].line;
    if (!net.lines[line]) net.lines[line] = { id: line, ord: Math.max(-1, ...Object.values(net.lines).map((l) => l.ord)) + 1, meta: {} };
    renameChain(net, ch, line);
  }
  const num = (id) => +id.replace(/^\D+/, '') || 0;
  const byLine = new Map();
  for (const ch of all) {
    const line = ch.ducts[0].line;
    if (!byLine.has(line)) byLine.set(line, []);
    byLine.get(line).push(ch);
  }
  for (const [line, list] of byLine) {
    if (list.length < 2) continue;
    list.sort((a, b) => Math.min(...a.ducts.map((x) => num(x.id))) - Math.min(...b.ducts.map((x) => num(x.id))));
    for (const ch of list.slice(1)) renameChain(net, ch, newLine(net, line, line, { cut: true }));
  }
}

// A side connector nothing is joined to is dropped (what hung on it is gone).
function dropFreeSides(net) {
  for (const d of ducts(net)) for (const { name, conn } of sides(d)) if (!conn.link) delete d.c[name];
}

/**
 * Change what a fitting is (Change Type / Replace), on the net:
 *   { id, to: 'tee' }      a tap made a tee: its main is cut there, the part after it a line of its own
 *   { id, to: 'tap' }      a tee made a tap: the ducts that carry straight on through it are one line again
 *   { id | conn, to: 'cap' | 'riser' | 'drop' | 'unit' | 'open', words }   what a duct end ends in (`conn`: the end's connector)
 *   { id, to: 'radius' | 'mitered' }   an elbow's kind
 *   { id | conn, jt }      the JDuctCAM fitting a joint or a tee is sent as
 */
export function replaceFitting(net, { id, conn: at, to, jt, words } = {}, opts) {
  return editNet(
    net,
    (n, rules) => {
      let el = id ? n.els[id] : null;
      let endConn = at || null;
      if (!el && at) {
        const l = linked(n, at);
        if (l && END_KINDS.has(l.el.kind)) el = l.el;
      }
      if (jt) {
        if (!el) refuse('Pick a fitting');
        const key = NODE_KINDS.has(el.kind) ? (el.kind === 'elbow' ? 'jElbow' : 'jTrans') : null;
        if (key) (el.fit ||= {})[key] = { type: jt };
        else el.jt = { type: jt };
        return { did: `${el.kind} sent as ${jt}`, made: [el.id] };
      }
      if (el && el.kind === 'elbow' && (to === 'radius' || to === 'mitered')) {
        (el.fit ||= {}).elbow = to;
        return { did: `${to} elbow`, made: [el.id] };
      }
      if (el && el.kind === 'tap' && to === 'tee') return tapToTeeNet(n, el, rules);
      if (el && el.kind === 'tee' && to === 'tap') return teeToTapNet(n, el, rules);
      if (['cap', 'riser', 'drop', 'unit', 'open'].includes(to)) {
        if (el && !END_KINDS.has(el.kind)) refuse(`${wordFor(el)[0].toUpperCase()}${wordFor(el).slice(1)} cannot be made ${to === 'open' ? 'an open end' : `a ${to}`}`);
        if (el) endConn = el.c.a.link;
        if (!endConn) refuse('Pick the end of a duct');
        const info = endInfo(n, endConn);
        const cur = linked(n, endConn);
        if (cur && !END_KINDS.has(cur.el.kind)) refuse(`${info.line}'s end is connected (${wordFor(cur.el)}): disconnect it first`);
        const said = cur ? { ...(cur.el.x || {}) } : { ...(info.duct.c[info.end].x || {}) };
        if (cur) removeEl(n, cur.el.id);
        delete info.duct.c[info.end].x;
        const keep = { ...(said.note ? { note: said.note } : {}), ...(words || {}) };
        if (to === 'open') {
          if (Object.keys(keep).length) info.duct.c[info.end].x = keep;
          return { did: `${info.line}'s end left open`, made: [] };
        }
        const made = addEl(n, { kind: to, at: info.pos.slice(), c: { a: { link: null } } });
        if (Object.keys(keep).length) made.x = keep;
        link(n, info.c, ref(made.id, 'a'));
        return { did: `${info.line}: ${to}`, made: [made.id] };
      }
      refuse(el ? `${wordFor(el)[0].toUpperCase()}${wordFor(el).slice(1)} cannot be made ${/^[aeiou]/.test(to || '') ? 'an' : 'a'} ${to}` : 'Pick a fitting');
    },
    opts,
  );
}

// A tap made a tee: the main is cut at the tap, a tee joins the two halves and the branch, the branch's end moves onto the tee.
// A tap right at a joint of its main (round 7: a branch on an elbow's heel at a riser, a bullhead) makes that joint the
// tee - an elbow or a coupling; at a transition or an offset it says to slide one of them first.
function tapToTeeNet(net, tap, rules) {
  const host = linked(net, ref(tap.id, 'h'));
  const branch = linked(net, ref(tap.id, 'b'));
  if (!host || !branch) refuse('The tap is not on a duct with a branch');
  const main = host.el;
  const t = host.conn.t;
  const length = ductLen(main);
  const min = rules.geometry.minPieceIn;
  const atEnd = t * length < min ? 'a' : (1 - t) * length < min ? 'b' : null;
  if (atEnd) {
    const node = linked(net, ref(main.id, atEnd));
    if (node && (node.el.kind === 'elbow' || node.el.kind === 'coupling')) return jointToTeeNet(net, tap, host, node.el, branch, rules);
    if (node && NODE_KINDS.has(node.el.kind)) refuse(`The tap is on ${main.line}'s ${node.el.kind}: slide the tap or the ${node.el.kind} along the duct first`);
  }
  const branchRef = ref(branch.el.id, branch.name);
  const note = tap.x?.note ? { note: tap.x.note } : null;
  removeEl(net, tap.id);
  delete main.c[host.name];
  const next = cutDuct(net, main, t, rules);
  const at = [main.c.b.pos[0], main.c.b.pos[1]];
  const tee = addEl(net, { kind: 'tee', at, c: { p0: { link: null }, p1: { link: null }, p2: { link: null } } });
  link(net, ref(main.id, 'b'), ref(tee.id, 'p0'));
  link(net, ref(tee.id, 'p1'), ref(next.id, 'a'));
  link(net, ref(tee.id, 'p2'), branchRef);
  if (note) tee.px = { p2: note };
  const b = endInfo(net, branchRef);
  moveEnd(net, b.duct, b.end, at);
  const type = fittingsFor('tee', main.size, rules)[0];
  if (type) tee.jt = { type };
  renameChain(net, chainOf(net, next), newLine(net, main.line, main.line, { cut: true }));
  return { did: `the tap on ${main.line} made a tee`, made: [tee.id] };
}

// A tap at a joint of its main made the tee there: the joint (an elbow, a coupling) is taken out and a tee joins its two
// straights and the branch, whose end moves onto the tee. The part of the main beyond the tee is a line of its own (the
// longer part keeps the main's name).
function jointToTeeNet(net, tap, host, node, branch, rules) {
  const a = linked(net, ref(node.id, 'a'));
  const b = linked(net, ref(node.id, 'b'));
  if (!a || !b || a.el.kind !== 'duct' || b.el.kind !== 'duct') refuse(`The ${node.kind} the tap is on has no straight on one side`);
  const at = node.at ? [node.at[0], node.at[1]] : [a.el.c[a.name].pos[0], a.el.c[a.name].pos[1]];
  const branchRef = ref(branch.el.id, branch.name);
  const note = tap.x?.note ? { note: tap.x.note } : null;
  const line = a.el.line;
  const legA = ref(a.el.id, a.name);
  const legB = ref(b.el.id, b.name);
  removeEl(net, tap.id);
  delete host.el.c[host.name];
  removeEl(net, node.id);
  const tee = addEl(net, { kind: 'tee', at, c: { p0: { link: null }, p1: { link: null }, p2: { link: null } } });
  // the pair that runs straight through it first: the branch and the leg it comes in line with (a bullhead's legs
  // when it is in line with neither)
  const b0 = endInfo(net, branchRef);
  const toward = (r) => {
    const e = endInfo(net, r);
    return dot2(e.out, b0.out);
  };
  const [thru, side] = toward(legA) < toward(legB) ? [legA, legB] : [legB, legA];
  link(net, thru, ref(tee.id, 'p0'));
  link(net, ref(tee.id, 'p1'), branchRef);
  link(net, ref(tee.id, 'p2'), side);
  if (note) tee.px = { p1: note };
  moveEnd(net, b0.duct, b0.end, at);
  const type = fittingsFor('tee', a.el.size, rules)[0];
  if (type) tee.jt = { type };
  // the main parted at the tee: the longer part keeps its name
  const chA = chainOf(net, a.el);
  const chB = chainOf(net, b.el);
  const lenOf = (ch) => ch.ducts.reduce((s, d) => s + ductLen(d), 0);
  const [keep, rest] = lenOf(chA) >= lenOf(chB) ? [chA, chB] : [chB, chA];
  renameChain(net, keep, line);
  renameChain(net, rest, newLine(net, line, line, { cut: true }));
  return { did: `${line}'s ${node.kind} made a tee with ${branch.el.line}`, made: [tee.id] };
}

// A tee made a tap: of its three ducts the two that carry straight on through it (one size, one height) become one
// straight again and the third taps onto it.
function teeToTapNet(net, tee, rules) {
  const ports = Object.keys(tee.c).filter((k) => tee.c[k].link).map((k) => ({ p: k, ...linked(net, ref(tee.id, k)) }));
  if (ports.length !== 3) refuse('Only a tee with three ducts on it can be made a tap');
  let pick = null;
  for (let i = 0; i < 3 && !pick; i++) {
    for (let j = i + 1; j < 3 && !pick; j++) {
      const a = ports[i];
      const b = ports[j];
      const da = outDir(a.el, a.name);
      const db = outDir(b.el, b.name);
      const fixed = (d) => !!net.lines[d.line]?.meta?.fixedZ;
      const sameHeight = sameZ(zOf(a.el), zOf(b.el)) || (!fixed(a.el) && !fixed(b.el));
      if (dot2(da, db) < -Math.cos(rules.geometry.inLineDeg * RAD) && sameSize(a.el.size, b.el.size) && sameHeight) pick = [a, b, ports[3 - i - j]];
    }
  }
  if (!pick) refuse('None of its ducts carry straight on through it at one size and height (put a transition or offset after it first)');
  let [first, second, branch] = pick;
  const at = tee.at.slice();
  const branchRef = ref(branch.el.id, branch.name);
  removeEl(net, tee.id);
  if (first.name === 'a' && second.name === 'a') reverseChain(net, chainOf(net, first.el));
  else if (first.name === 'b' && second.name === 'b') reverseChain(net, chainOf(net, second.el));
  else if (first.name === 'a') [first, second] = [second, first];
  const d1 = first.el;
  const d2 = second.el;
  d1.c.b.pos = [at[0], at[1], zOf(d1)];
  d2.c.a.pos = [at[0], at[1], zOf(d2)];
  const joint = addEl(net, { kind: 'coupling', line: d1.line, at, c: { a: { link: null }, b: { link: null } } });
  link(net, ref(d1.id, 'b'), ref(joint.id, 'a'));
  link(net, ref(joint.id, 'b'), ref(d2.id, 'a'));
  renameChain(net, chainOf(net, d1), d1.line);
  const merged = closeUp(net, d1, joint, d2);
  const tap = addTap(net, merged, project(merged, at));
  link(net, ref(tap.id, 'b'), branchRef);
  return { did: `the tee on ${merged.line} made a tap`, made: [tap.id] };
}

/**
 * Take an element out of the net. `heal`: close up what it leaves (a joint between two straights in line, a tee of
 * two ducts in line, a tee of three made a tap and the tap taken out) instead of leaving the ends open.
 */
export function deleteFitting(net, { id, heal = true } = {}, opts) {
  return editNet(
    net,
    (n, rules) => {
      const el = n.els[id];
      if (!el) refuse('That is not in the takeoff any more');
      if (el.kind === 'vav' || el.kind === 'terminal') refuse(`${el.tag} is not ductwork: take it out where it is listed`);
      if (el.kind === 'duct') {
        for (const { conn: c } of sides(el)) {
          const l = c.link && conn(n, c.link);
          if (l) removeEl(n, l.el.id);
        }
        for (const end of ['a', 'b']) {
          const l = linked(n, ref(el.id, end));
          if (l) {
            if (NODE_KINDS.has(l.el.kind) || END_KINDS.has(l.el.kind) || l.el.kind === 'tap') removeEl(n, l.el.id);
            else if (l.el.kind === 'tee') {
              unlink(n, ref(el.id, end));
              openTee(n, l.el, heal, rules);
            }
          }
        }
        removeEl(n, el.id);
        dropFreeSides(n);
        return { did: `a straight of ${el.line} taken out`, made: [] };
      }
      if (NODE_KINDS.has(el.kind)) {
        const { before, after } = around(n, el);
        if (heal && before && after && inLine(before, after, rules) && sameSize(before.size, after.size) && sameZ(zOf(before), zOf(after))) {
          closeUp(n, before, el, after);
          return { did: `${before.line}: the ${el.kind} taken out, the straight closed up`, made: [before.id] };
        }
        removeEl(n, el.id);
        return { did: `the ${el.kind} taken out (both ends left open)`, made: [] };
      }
      if (el.kind === 'tee') {
        if (heal && Object.keys(el.c).filter((k) => el.c[k].link).length === 3) {
          let tap = null;
          try {
            tap = n.els[teeToTapNet(n, el, rules).made[0]];
          } catch (e) {
            if (!(e instanceof NetRefusal)) throw e;
          }
          if (tap) {
            removeEl(n, tap.id);
            dropFreeSides(n);
            return { did: 'the tee taken out, the main closed up, the branch left open', made: [] };
          }
        }
        removeEl(n, el.id);
        return { did: 'the tee taken out (its ends left open)', made: [] };
      }
      removeEl(n, el.id);
      dropFreeSides(n);
      return { did: `the ${el.kind} taken out`, made: [] };
    },
    { ...opts, strict: false },
  );
}

// A tee a straight is taken out of: with one duct left it goes; with two in line they close up into one straight.
function openTee(net, tee, heal, rules) {
  const joined = Object.keys(tee.c).filter((k) => tee.c[k].link);
  if (joined.length <= 1) {
    removeEl(net, tee.id);
    return;
  }
  for (const k of Object.keys(tee.c)) if (!tee.c[k].link) delete tee.c[k];
  if (!heal || joined.length !== 2) return;
  const [a, b] = joined.map((k) => linked(net, ref(tee.id, k)));
  if (!(dot2(outDir(a.el, a.name), outDir(b.el, b.name)) < -Math.cos(rules.geometry.inLineDeg * RAD) && sameSize(a.el.size, b.el.size) && sameZ(zOf(a.el), zOf(b.el)))) return;
  const at = tee.at.slice();
  removeEl(net, tee.id);
  let [first, second] = [a, b];
  if (first.name === 'a' && second.name === 'a') reverseChain(net, chainOf(net, first.el));
  else if (first.name === 'b' && second.name === 'b') reverseChain(net, chainOf(net, second.el));
  else if (first.name === 'a') [first, second] = [second, first];
  first.el.c.b.pos = [at[0], at[1], zOf(first.el)];
  second.el.c.a.pos = [at[0], at[1], zOf(second.el)];
  const joint = addEl(net, { kind: 'coupling', line: first.el.line, at, c: { a: { link: null }, b: { link: null } } });
  link(net, ref(first.el.id, 'b'), ref(joint.id, 'a'));
  link(net, ref(joint.id, 'b'), ref(second.el.id, 'a'));
  renameChain(net, chainOf(net, first.el), first.el.line);
  closeUp(net, first.el, joint, second.el);
}
