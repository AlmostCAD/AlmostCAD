// The takeoff's fitting net (pure, Node-tested): what is connected to what, kept in the takeoff (0.27.0).
//
// A takeoff is runs (a line of straights with points and sizes); this is the same thing as a building model holds it - elements
// with CONNECTORS that are joined to each other. Read once when a takeoff opens (`netFromJob`, which writes down every
// guess it had to make as a note), changed by the edits (edit.js works on a copy and `verifyEdit` refuses an edit
// that breaks it), written back as runs (`jobFromNet`) - after that nothing is found by distance.
//
//   net     { v, seq, els: { id: el }, lines: { name: { id, ord, meta, endFit } }, base, notes: [{ kind, text, ids }] }
//   el      { id, kind, c: { name: connector }, ... }
//     duct       D1  a straight: c.a / c.b (the ends, each with `pos` [x, y, z]); size, sys, line, acc; side
//                    connectors s1, s2 ... (`side`, t along 0..1, off across) hold a tap, a runout or a collar
//     coupling / elbow / transition / offset   the joint between two straights of a line (c.a, c.b; fit)
//     tee        T2  a fitting of 3 or more ducts' ends (c.p0, c.p1 ...)
//     tap        P3  a branch's collar on a duct's side (c.h = host side, c.b = the branch's end)
//     vav V4 (c.in, c.out) · terminal N5 (c.n) · runout R6 / collar C7 (c.h on a duct's side, c.n the device)
//     cap / riser / drop / unit  what an end ends in (c.a; a drop also c.g to its grille)
//   connector  { link: 'D1:b' | null, pos?, side?, t?, off?, x? }   `x` = what the run's end said besides its kind
//
// Ids are D1, T2, P3 ... (`seq` counts up, never reused in a net). Lengths in inches, angles in the rules' degrees.
import RULES from './fittingModel.json' with { type: 'json' };

export const NODE_KINDS = new Set(['elbow', 'transition', 'offset', 'coupling']);
export const END_KINDS = new Set(['cap', 'riser', 'drop', 'unit']);
export const SIDE_KINDS = new Set(['tap', 'runout', 'collar']);
const RAD = Math.PI / 180;
export const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add2 = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const mul2 = (a, s) => [a[0] * s, a[1] * s];
export const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];
const len2 = (a) => Math.hypot(a[0], a[1]);
export const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm2 = (a) => {
  const l = len2(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l] : [0, 0];
};
const perp2 = (a) => [-a[1], a[0]];

/** An empty net. */
export function newNet() {
  return { v: 1, seq: 0, els: {}, lines: {}, base: null, notes: [] };
}
export const cloneNet = (net) => structuredClone(net);
/** The name of one connector of an element: `D1:b`. */
export const ref = (id, name) => `${id}:${name}`;

/** `D1:b` -> ['D1', 'b']. */
export function splitRef(r) {
  const i = r.lastIndexOf(':');
  return [r.slice(0, i), r.slice(i + 1)];
}

function newId(net, kind) {
  const prefix = { duct: 'D', tee: 'T', tap: 'P', vav: 'V', terminal: 'N', runout: 'R', collar: 'C' }[kind] || 'F';
  let id;
  do id = `${prefix}${++net.seq}`; while (net.els[id]);
  return id;
}

/** Put an element in the net (it gets an id and its connector table if it has none). */
export function addEl(net, el) {
  el.id ||= newId(net, el.kind);
  el.c ||= {};
  net.els[el.id] = el;
  return el;
}

/** The connector `ref` names: { el, name, conn }, or null. */
export function conn(net, r) {
  if (!r) return null;
  const [id, name] = splitRef(r);
  const el = net.els[id];
  return el && el.c[name] ? { el, name, conn: el.c[name] } : null;
}

/** Join two free connectors (both ways). */
export function link(net, a, b) {
  const ca = conn(net, a);
  const cb = conn(net, b);
  if (!ca || !cb) throw new Error(`link: no connector ${ca ? b : a}`);
  if (ca.conn.link || cb.conn.link) throw new Error(`link: ${ca.conn.link ? a : b} is already connected`);
  ca.conn.link = b;
  cb.conn.link = a;
}

/** Let go of a connector; returns what it was joined to. */
export function unlink(net, r) {
  const c = conn(net, r);
  if (!c || !c.conn.link) return null;
  const other = c.conn.link;
  const o = conn(net, other);
  c.conn.link = null;
  if (o && o.conn.link === r) o.conn.link = null;
  return other;
}

/** What a connector is joined to: { el, name, conn }, or null when it is free. */
export const linked = (net, r) => {
  const c = conn(net, r);
  return c?.conn.link ? conn(net, c.conn.link) : null;
};

/** Take an element out; everything joined to it is let go. */
export function removeEl(net, id) {
  const el = net.els[id];
  if (el) {
    for (const name of Object.keys(el.c)) unlink(net, ref(id, name));
    delete net.els[id];
  }
}

/** Every straight, in the order they were made. */
export const ducts = (net) => Object.values(net.els).filter((e) => e.kind === 'duct');

/** The straight with this id (or null). */
export function ductNamed(net, id) {
  const d = net.els[id];
  return d && d.kind === 'duct' ? d : null;
}

const vec = (d) => sub2(d.c.b.pos, d.c.a.pos);
export const ductLen = (d) => len2(vec(d));
const dirOf = (d) => norm2(vec(d));
/** The way a straight's end faces (out of the straight). */
export const outDir = (d, end) => (end === 'b' ? dirOf(d) : mul2(dirOf(d), -1));

/** Where something on a straight's side is in plan: `s` = { t, off }. */
export function posAt(d, s) {
  const dir = dirOf(d);
  return add2(add2(d.c.a.pos, mul2(vec(d), s.t)), mul2(perp2(dir), s.off || 0));
}

/** Where plan point `p` falls on a straight: t clamped 0..1 (`raw` not), the side it is off (`off`), the foot, the distance. */
export function project(d, p) {
  const v = vec(d);
  const vv = dot2(v, v);
  const raw = vv > 1e-9 ? dot2(sub2(p, d.c.a.pos), v) / vv : 0;
  const t = Math.max(0, Math.min(1, raw));
  const at = add2(d.c.a.pos, mul2(v, t));
  const off = vv > 1e-9 ? cross2(norm2(v), sub2(p, at)) : 0;
  return { t, raw, off, at, dist: dist2(p, at) };
}

/** The name of the next free side connector of a straight. */
export function freeSide(d) {
  let i = 1;
  while (d.c[`s${i}`]) i++;
  return `s${i}`;
}

/** A straight's side connectors: [{ name, conn }]. */
export const sides = (d) => Object.entries(d.c).filter(([, c]) => c.side).map(([name, conn]) => ({ name, conn }));
/** A straight's height (its centerline, null = the takeoff's default). */
export const zOf = (d) => d.c.a.pos[2];
export const sameSize = (a, b) => !!a && !!b && a.shape === b.shape && Math.abs(a.w - b.w) < 1e-6 && Math.abs(a.d - b.d) < 1e-6;
const shapeOf = (s) => (s?.shape === 'round' ? 'round' : s?.shape === 'oval' ? 'oval' : 'rect');
export const sameZ = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-6);

/** The straights either side of a joint: { before, after } (null where it is not a straight). */
export function around(net, node) {
  const a = linked(net, ref(node.id, 'a'));
  const b = linked(net, ref(node.id, 'b'));
  return { before: a?.el.kind === 'duct' ? a.el : null, after: b?.el.kind === 'duct' ? b.el : null };
}

/** What a joint between two straights is: a coupling, an elbow (they turn), a transition (the size changes), an offset (the height does). */
export function nodeKind(before, after, rules = RULES) {
  if (!before || !after) return 'coupling';
  const a = dirOf(before);
  const b = dirOf(after);
  const turn = Math.acos(Math.max(-1, Math.min(1, dot2(a, b))));
  return len2(a) > 0 && len2(b) > 0 && turn > rules.geometry.turnDeg * RAD
    ? 'elbow'
    : sameZ(zOf(before), zOf(after))
      ? sameSize(before.size, after.size)
        ? 'coupling'
        : 'transition'
      : 'offset';
}

/** Call the joints (all, or the ids) what their straights now make them. */
export function retypeNodes(net, ids = null, rules = RULES) {
  for (const n of ids ? ids.map((i) => net.els[i]).filter(Boolean) : Object.values(net.els)) {
    if (!NODE_KINDS.has(n.kind)) continue;
    const { before, after } = around(net, n);
    n.kind = nodeKind(before, after, rules);
  }
}

function nodeBeyond(net, duct, end) {
  const n = linked(net, ref(duct.id, end));
  if (!n || !NODE_KINDS.has(n.el.kind)) return null;
  const d = linked(net, ref(n.el.id, n.name === 'a' ? 'b' : 'a'));
  return d && d.el.kind === 'duct' ? { duct: d.el, node: n.el } : null;
}

/** The line a straight is in, joint by joint: { ducts: [first .. last], nodes: [between], loop }. */
export function chainOf(net, duct) {
  const seen = new Set([duct.id]);
  let first = duct;
  let loop = false;
  for (;;) {
    const s = nodeBeyond(net, first, 'a');
    if (!s) break;
    if (seen.has(s.duct.id)) {
      loop = true;
      break;
    }
    seen.add(s.duct.id);
    first = s.duct;
  }
  const chain = { ducts: [first], nodes: [], loop };
  const inChain = new Set([first.id]);
  let last = first;
  for (;;) {
    const s = nodeBeyond(net, last, 'b');
    if (!s || inChain.has(s.duct.id)) {
      if (s) chain.loop = true;
      break;
    }
    chain.nodes.push(s.node);
    chain.ducts.push(s.duct);
    inChain.add(s.duct.id);
    last = s.duct;
  }
  return chain;
}

/** Every line of straights, in the order of the lines. */
export function chains(net) {
  const seen = new Set();
  const out = [];
  for (const d of ducts(net)) {
    if (seen.has(d.id)) continue;
    const c = chainOf(net, d);
    for (const x of c.ducts) seen.add(x.id);
    out.push(c);
  }
  const ord = (c) => net.lines[c.ducts[0].line]?.ord ?? Infinity;
  return out.sort((a, b) => ord(a) - ord(b));
}

function freeLineName(net, name) {
  const used = new Set(Object.keys(net.lines));
  for (const d of ducts(net)) used.add(d.line);
  if (!used.has(name)) return name;
  const m = /^(.*?)(\d+)$/.exec(name);
  const stem = m ? m[1] : name;
  let n = m ? +m[2] + 1 : 2;
  while (used.has(`${stem}${n}`)) n++;
  return `${stem}${n}`;
}

// A line cut in two keeps its name for the first part and the next letter after it for the second (D4 -> D4b).
function cutLineName(net, name) {
  const used = new Set(Object.keys(net.lines));
  for (const d of ducts(net)) used.add(d.line);
  // (a lettered part cut again takes the next letter: SA-4b's far part is SA-4c - round 7, two tees in one line made
  // SA-4bb, as the takeoff's own cut does)
  const m = /^(.*\d)([b-y])$/.exec(name);
  const base = m ? m[1] : name;
  for (const ch of 'bcdefghijklmnopqrstuvwxyz'.slice(m ? m[2].charCodeAt(0) - 97 : 0)) if (!used.has(`${base}${ch}`)) return `${base}${ch}`;
  return freeLineName(net, `${name}z`);
}

/** Start a line record (a new name next to `name`, its details copied from `from`); `cut`: the lettered name of a line cut in two. */
export function newLine(net, name, from = null, { cut = false } = {}) {
  const id = cut ? cutLineName(net, name) : freeLineName(net, name);
  const ord = Math.max(-1, ...Object.values(net.lines).map((l) => l.ord)) + 1;
  net.lines[id] = { id, ord, meta: from ? structuredClone(net.lines[from]?.meta || {}) : {} };
  return id;
}

/** Put a whole chain under one line name. */
export function renameChain(net, chain, line) {
  for (const d of chain.ducts) d.line = line;
  for (const n of chain.nodes) n.line = line;
}

/** Drop the line records no straight is in any more. */
export function dropEmptyLines(net) {
  const used = new Set(ducts(net).map((d) => d.line));
  for (const l of Object.keys(net.lines)) if (!used.has(l)) delete net.lines[l];
}

/** Turn a chain end for end (its ends, what is on its sides and its fittings with it). */
export function reverseChain(net, chain) {
  const ids = new Set([...chain.ducts, ...chain.nodes].map((e) => e.id));
  for (const id of ids) {
    const el = net.els[id];
    const a = el.c.a;
    el.c.a = el.c.b;
    el.c.b = a;
    if (el.kind === 'duct') {
      for (const { conn } of sides(el)) {
        conn.t = 1 - conn.t;
        conn.off = -(conn.off || 0);
      }
      for (const acc of el.acc || []) {
        acc.t = 1 - acc.t;
        acc.off = -(acc.off || 0);
      }
    } else if (el.fit && (el.fit.jTrans || el.fit.jElbow)) el.fit.flipped = !el.fit.flipped;
  }
  const swap = (r) => {
    if (!r) return r;
    const [id, name] = splitRef(r);
    return ids.has(id) && (name === 'a' || name === 'b') ? ref(id, name === 'a' ? 'b' : 'a') : r;
  };
  for (const el of Object.values(net.els)) for (const c of Object.values(el.c)) c.link = swap(c.link);
  chain.ducts.reverse();
  chain.nodes.reverse();
  return chain;
}

/** The JDuctCAM fitting types the rules name for `what` (elbow, tee, cross, tap, cap, accessory) at this size's shape. */
export const fittingsFor = (what, size, rules = RULES) => rules.fittings[what]?.[shapeOf(size)] || [];

/** Do two straights run on in one line (same way, within the rules' angle and offset)? */
export function inLine(a, b, rules = RULES) {
  const da = dirOf(a);
  const db = dirOf(b);
  if (Math.acos(Math.max(-1, Math.min(1, dot2(da, db)))) > rules.geometry.inLineDeg * RAD) return false;
  return Math.abs(cross2(da, sub2(b.c.a.pos, a.c.a.pos))) <= rules.geometry.inLineOffsetIn;
}

/**
 * How far from `along` (inches from the straight's `a` end) to the next fitting that is not a coupling either way:
 * { back, ahead, backAt, aheadAt } (the fitting's kind, or 'end' where the line ends).
 */
export function runAround(net, duct, along) {
  const ch = chainOf(net, duct);
  const i = ch.ducts.findIndex((d) => d.id === duct.id);
  let back = along;
  let ahead = ductLen(duct) - along;
  let backAt = 'end';
  let aheadAt = 'end';
  for (let k = i - 1; k >= 0; k--) {
    if (ch.nodes[k].kind !== 'coupling') {
      backAt = ch.nodes[k].kind;
      break;
    }
    back += ductLen(ch.ducts[k]);
  }
  for (let k = i; k < ch.nodes.length; k++) {
    if (ch.nodes[k].kind !== 'coupling') {
      aheadAt = ch.nodes[k].kind;
      break;
    }
    ahead += ductLen(ch.ducts[k + 1]);
  }
  return { back, ahead, backAt, aheadAt };
}
