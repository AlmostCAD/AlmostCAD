// Checks on the takeoff's fitting net (pure, Node-tested; fittingNet.js): is every connection whole and sensible, did an
// edit break something that was fine before, and the connection problems CHECK shows (0.27.0).
//
//   netProblems(net) -> [{ sev: 'error' | 'warning', code, text, ids }]   what is wrong with the net as it stands
//   verifyNet(before, after) -> { ok, why?, problems? }                   a job before an edit and after it
//   openNet(job) -> notes                                                  read a job once, fill in what it left out
//   connectionProblems(job) -> CHECK items                                 what CHECK lists under Connections
import RULES from './fittingModel.json' with { type: 'json' };
import { NODE_KINDS, END_KINDS, SIDE_KINDS, dist2, ref, splitRef, linked, ductLen, around, nodeKind, chainOf, runAround } from './fittingNet.js';
import { netFromJob } from './netConvert.js';
import { sharpTaps } from './geometry.js';

/** Every connection problem in a net. Errors first make the rest moot: broken links are reported alone. */
export function netProblems(net, { rules = RULES } = {}) {
  const out = [];
  const coincide = rules.match.coincideIn;
  const error = (code, text, ids) => out.push({ sev: 'error', code, text, ids });
  const warn = (code, text, ids) => out.push({ sev: 'warning', code, text, ids });
  const at = (r) => connAt(net, r);
  for (const el of Object.values(net.els)) {
    for (const [name, c] of Object.entries(el.c)) {
      if (!c.link) continue;
      const o = at(c.link);
      if (o) {
        if (o.conn.link !== ref(el.id, name)) error('link', `${el.id}:${name} and ${c.link} do not name each other`, [el.id, o.el.id]);
      } else error('link', `${el.id}:${name} is joined to ${c.link}, which is not there`, [el.id]);
    }
  }
  if (out.length) return out;
  for (const el of Object.values(net.els)) {
    const nb = (name) => (el.c[name]?.link ? at(el.c[name].link) : null);
    if (el.kind === 'duct') {
      if (ductLen(el) < coincide) warn('zero', `${el.line}: a straight with no length`, [el.id]);
      for (const end of ['a', 'b']) {
        const o = nb(end);
        if (o) {
          if (o.el.kind === 'duct') error('duct-duct', `${el.line}: two straights joined with no fitting between them`, [el.id, o.el.id]);
          if (SIDE_KINDS.has(o.el.kind) && o.name === 'h') error('end-on-side', `${el.line}: a duct end is joined where a side connector should be`, [el.id, o.el.id]);
          if (o.el.kind === 'terminal' || o.el.kind === 'runout' || o.el.kind === 'collar') error('end-terminal', `${el.line}: a duct end joined straight to an air device (it needs a drop or flex)`, [el.id, o.el.id]);
        }
      }
      for (const [name, c] of Object.entries(el.c)) {
        if (!c.side) continue;
        if (!(c.t >= 0 && c.t <= 1)) error('side', `${el.line}: something on its side sits off its length (t ${c.t})`, [el.id]);
        const o = nb(name);
        if (o) {
          if (!SIDE_KINDS.has(o.el.kind) || o.name !== 'h') error('side', `${el.line}: its side is joined to ${o.el.kind} ${o.el.id}, which does not sit on a duct's side`, [el.id, o.el.id]);
        } else error('side-free', `${el.line}: an empty side connector`, [el.id]);
      }
      continue;
    }
    if (NODE_KINDS.has(el.kind)) {
      const a = nb('a');
      const b = nb('b');
      if (!a || !b || a.el.kind !== 'duct' || b.el.kind !== 'duct') {
        error('node', `${el.kind} ${el.id} is not between two straights`, [el.id]);
        continue;
      }
      if (a.name !== 'b' || b.name !== 'a') error('order', `${el.kind} ${el.id} is turned the wrong way in its line`, [el.id, a.el.id, b.el.id]);
      for (const x of [a, b]) {
        if (dist2(x.el.c[x.name].pos, el.at) > coincide) error('apart', `${a.el.line}: a straight's end is ${round1(dist2(x.el.c[x.name].pos, el.at))}" from its ${el.kind}`, [el.id, x.el.id]);
      }
      if (a.el.sys !== b.el.sys) error('system', `${a.el.line}: ${a.el.sys} and ${b.el.sys} in one line`, [el.id]);
      if (a.el.line !== b.el.line) error('line', `one line under two names (${a.el.line}, ${b.el.line})`, [el.id]);
      const { before, after } = around(net, el);
      if (nodeKind(before, after, rules) !== el.kind) error('kind', `${el.id} is called ${el.kind} but its straights make a ${nodeKind(before, after, rules)}`, [el.id]);
      continue;
    }
    if (el.kind === 'tee') {
      const names = Object.keys(el.c);
      const joined = names.map((m) => nb(m)).filter(Boolean);
      const label = `the tee where ${[...new Set(joined.filter((m) => m.el.kind === 'duct').map((m) => m.el.line))].join(', ') || 'nothing'} meet`;
      if (joined.length < 2) error('tee', `${label} has ${joined.length} duct${joined.length === 1 ? '' : 's'} on it`, [el.id]);
      if (joined.length < names.length) warn('tee-open', `${label} has an open port`, [el.id]);
      const systems = new Set();
      for (const m of joined) {
        if (m.el.kind !== 'duct' || (m.name !== 'a' && m.name !== 'b')) {
          error('tee', `tee ${el.id} is joined to something other than a duct end`, [el.id, m.el.id]);
          continue;
        }
        systems.add(m.el.sys);
        const reach = m.el.size.w / 2 + coincide;
        if (dist2(m.el.c[m.name].pos, el.at) > reach) error('apart', `${m.el.line}: its end is ${round1(dist2(m.el.c[m.name].pos, el.at))}" from the tee it is on`, [el.id, m.el.id]);
      }
      if (systems.size > 1) error('system', `${label} joins ${[...systems].join(' and ')}`, [el.id]);
      continue;
    }
    if (el.kind === 'tap') {
      const h = nb('h');
      const b = nb('b');
      if (!h || h.el.kind !== 'duct' || !h.conn.side) {
        error('tap', `tap ${el.id} is not on a duct's side`, [el.id]);
        continue;
      }
      if (b && (b.el.kind !== 'duct' || (b.name !== 'a' && b.name !== 'b'))) error('tap', `tap ${el.id}'s branch is not a duct end`, [el.id]);
      if (!b) warn('tap-open', `a tap on ${h.el.line} with no branch`, [el.id]);
      if (b && b.el.sys !== h.el.sys) error('system', `${b.el.line} (${b.el.sys}) taps onto ${h.el.line} (${h.el.sys})`, [el.id, b.el.id, h.el.id]);
      if (b && b.el.kind === 'duct') {
        const reach = h.el.size.w / 2 + rules.match.hostSlackIn;
        if (Math.abs(h.conn.off || 0) > reach) warn('tap-off', `${b.el.line} taps onto ${h.el.line} ${round1(Math.abs(h.conn.off))}" from its centerline`, [el.id]);
        if (b.el.line === h.el.line || chainOf(net, b.el).ducts.some((w) => w.id === h.el.id)) error('loop', `${b.el.line} taps onto its own line`, [el.id]);
        const ar = runAround(net, h.el, (h.conn.t || 0) * ductLen(h.el));
        const back = ar.backAt === 'end' ? Infinity : ar.back;
        const ahead = ar.aheadAt === 'end' ? Infinity : ar.ahead;
        const room = Math.min(back, ahead);
        const beside = back < ahead ? ar.backAt : ar.aheadAt;
        const need = b.el.size.w / 2 + rules.geometry.tapEdgeIn;
        if (!(Math.abs(h.conn.off || 0) > reach)) {
          if (room < b.el.size.w / 2 - coincide) warn('tap-overlap', `${b.el.line}'s tap on ${h.el.line} runs into the ${beside}`, [el.id]);
          else if (room < need) warn('tap-near', `${b.el.line}'s tap on ${h.el.line} is ${round1(room)}" from the ${beside} (${round1(need)}" keeps the collar clear)`, [el.id]);
        }
      }
      continue;
    }
    if (END_KINDS.has(el.kind)) {
      const h = nb('a');
      if (!h || h.el.kind !== 'duct' || (h.name !== 'a' && h.name !== 'b')) error('end', `${el.kind} ${el.id} is not on a duct end`, [el.id]);
      else if (dist2(h.el.c[h.name].pos, el.at) > coincide) error('apart', `${h.el.line}: its ${el.kind} is ${round1(dist2(h.el.c[h.name].pos, el.at))}" off its end`, [el.id]);
      if (el.c.g) {
        const g = nb('g');
        if (g && g.el.kind !== 'terminal') error('end', `drop ${el.id} goes to ${g.el.kind} ${g.el.id}, not a grille`, [el.id]);
      }
      continue;
    }
    if (el.kind === 'vav') {
      for (const port of ['in', 'hot', 'out']) {
        if (!el.c[port]) continue;
        const p = nb(port);
        if (p && (p.el.kind !== 'duct' || (p.name !== 'a' && p.name !== 'b'))) error('vav', `${el.tag}'s ${port} is joined to something other than a duct end`, [el.id]);
      }
      const i = nb('in');
      const hot = el.c.hot ? nb('hot') : null;
      const o = nb('out');
      if (i && o && i.el.sys !== o.el.sys) error('system', `${el.tag}: ${i.el.sys} in, ${o.el.sys} out`, [el.id]);
      if (hot && o && hot.el.sys !== o.el.sys) error('system', `${el.tag}: ${hot.el.sys} into its hot deck, ${o.el.sys} out`, [el.id]);
      continue;
    }
    if (el.kind === 'runout' || el.kind === 'collar') {
      const h = nb('h');
      if (!h || h.el.kind !== 'duct' || !h.conn.side) error('hosted', `${el.kind} ${el.id} is not on a duct's side`, [el.id]);
      const n = nb('n');
      if (n && n.el.kind !== 'terminal') error('hosted', `${el.kind} ${el.id} feeds ${n.el.kind} ${n.el.id}, not an air device`, [el.id]);
    }
  }
  const chainOfDuct = new Map();
  for (const d of Object.values(net.els)) {
    if (d.kind !== 'duct' || chainOfDuct.has(d.id)) continue;
    const ch = chainOf(net, d);
    for (const x of ch.ducts) chainOfDuct.set(x.id, ch);
    if (ch.loop) error('loop', `${d.line} runs round in a loop`, ch.ducts.map((x) => x.id));
    const names = new Set(ch.ducts.map((x) => x.line));
    if (names.size > 1) error('line', `one line under ${names.size} names (${[...names].join(', ')})`, ch.ducts.map((x) => x.id));
    for (const x of ch.ducts) if (!net.lines[x.line]) error('line', `${x.line} has no line record`, [x.id]);
  }
  const byName = new Map();
  for (const [id, ch] of chainOfDuct) {
    const name = net.els[id].line;
    const first = ch.ducts[0].id;
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name).add(first);
  }
  for (const [name, set] of byName) if (set.size > 1) error('line-name', `${set.size} separate lines are all called ${name}`, [...set]);
  return out;
}
const round1 = (n) => Math.round(n * 10) / 10;

function connAt(net, r) {
  const [id, name] = splitRef(r);
  const el = net.els[id];
  return el && el.c[name] ? { el, name, conn: el.c[name] } : null;
}
/** A problem by what it is and what it is about (the same problem before and after an edit has the same key). */
export const problemKey = (p) => `${p.code}|${[...p.ids].sort().join(',')}`;

// A duct end of the net as the run end it is: { run, which } (null when it is not at a line's end).
function runEnd(net, r) {
  const [id, name] = [r.slice(0, r.lastIndexOf(':')), r.slice(r.lastIndexOf(':') + 1)];
  const el = net.els[id];
  if (!el || el.kind !== 'duct') return null;
  const ch = chainOf(net, el);
  return name === 'a' && ch.ducts[0].id === el.id
    ? { run: el.line, which: 'start' }
    : name === 'b' && ch.ducts[ch.ducts.length - 1].id === el.id
      ? { run: el.line, which: 'end' }
      : null;
}

/**
 * Read a takeoff once, when it is opened: the connections it names are taken, the rest found by the rules' distances.
 * What was found is written into the job (a tee's `with`, a box's tag) so it is stored from now on, and each guess is
 * listed in the job's flags (CHECK shows them as notes). Returns the net's notes.
 */
export function openNet(job, { rules = RULES } = {}) {
  const net = netFromJob(job, { rules });
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  for (const el of Object.values(net.els)) {
    if (el.kind === 'tee') {
      const ends = Object.keys(el.c).map((k) => el.c[k].link && runEnd(net, el.c[k].link)).filter(Boolean);
      for (const e of ends) {
        const run = runs.get(e.run);
        if (!run || run[e.which].k !== 'tee') continue;
        const others = ends.filter((x) => x.run !== e.run).map((x) => x.run);
        if (others.length) run[e.which].with = [...new Set(others)];
      }
    } else if (el.kind === 'vav') {
      for (const port of ['in', 'hot', 'out']) {
        const e = el.c[port]?.link && runEnd(net, el.c[port].link);
        const run = e && runs.get(e.run);
        if (run && !run[e.which].tag) run[e.which].tag = el.tag;
      }
    }
  }
  const named = (text) => [...text.matchAll(/([^\s,]+)'s\b/g)].map((m) => m[1]);
  job.flags = (job.flags || []).filter((f) => !f.startsWith(OPENED) || named(f.slice(OPENED.length)).every((id) => runs.has(id)));
  for (const n of net.notes) {
    if (n.kind === 'guess') {
      const f = `${OPENED}${n.text}`;
      if (!job.flags.includes(f)) job.flags.push(f);
    }
  }
  return net.notes;
}
const OPENED = 'Connected when opened: ';
// A problem's text without the numbers and the letters of a cut line, so the same problem reads the same after an edit.
const textKey = (p) => `${p.code}|${p.text.replace(/-?\d+(\.\d+)?"/g, '#"').replace(/\b([A-Z][A-Z0-9]*-?[A-Z0-9-]*?\d+)[b-z]\b/g, '$1')}`;

// Where a problem is, for its key: the first element with a place.
function siteOf(net, p) {
  for (const id of p.ids) {
    const el = net.els[id];
    if (el) {
      if (el.at) return el.at;
      if (el.kind === 'duct') return [(el.c.a.pos[0] + el.c.b.pos[0]) / 2, (el.c.a.pos[1] + el.c.b.pos[1]) / 2];
    }
  }
  return null;
}
const placeKey = (net, p) => {
  const at = siteOf(net, p);
  const who = p.text.split(/'s |[ (]/)[0].replace(/^([A-Z]+-?\d+)[b-z]$/, '$1');
  return at ? `${p.code}|${who}|${Math.round(at[0] / 3)},${Math.round(at[1] / 3)}` : `${p.code}|${p.text.replace(/\b([A-Z]+-?\d+)[b-z]\b/g, '$1')}`;
};
const SOFT = new Set(['tap-overlap']);

/**
 * An edit's check: the job before and after it. Only what the edit ADDS counts (a takeoff that opens with a problem
 * can still be edited); a tap sitting on a fitting counts as breaking it. { ok: true } or { ok: false, why, problems }.
 */
export function verifyNet(before, after, { rules = RULES } = {}) {
  const keys = (j) => netProblems(netFromJob(j, { rules }), { rules }).filter((p) => p.sev === 'error' || SOFT.has(p.code)).map((p) => textKey(p));
  let was;
  try {
    was = keys(before);
  } catch {
    return { ok: true };
  }
  const left = new Map();
  for (const k of was) left.set(k, (left.get(k) || 0) + 1);
  const added = [];
  const now = netProblems(netFromJob(after, { rules }), { rules }).filter((p) => p.sev === 'error' || SOFT.has(p.code));
  for (const p of now) {
    const k = textKey(p);
    if (left.get(k) > 0) left.set(k, left.get(k) - 1);
    else added.push(p);
  }
  if (added.length) return { ok: false, why: `That would break the takeoff: ${added[0].text}`, problems: added };
  // (round 136) a tap that turns back over itself past the sharpest elbow TAKEOFF builds is refused with the reason
  try {
    const sharpWas = new Set(sharpTaps(before).map((x) => `${x.run}:${x.which}`));
    const sharp = sharpTaps(after).filter((x) => !sharpWas.has(`${x.run}:${x.which}`));
    if (sharp.length) return { ok: false, why: sharp[0].text, problems: sharp };
  } catch { /* a job geometry cannot read is the net's to refuse */ }
  return { ok: true };
}
const SHOWN = new Set(['system', 'loop', 'tap-overlap', 'tap-near', 'line', 'line-name']);

/** What CHECK lists under Connections: the net's problems of those kinds, and the guesses made when the takeoff was opened. */
export function connectionProblems(job, { rules = RULES } = {}) {
  let net;
  try {
    net = netFromJob(job, { rules });
  } catch {
    return [];
  }
  const out = [];
  const high = (job.heights?.ceiling ?? 108) + 12;
  const lines = (id) => {
    const el = net.els[id];
    return el ? (el.kind === 'duct' ? [el.line] : Object.keys(el.c).map((k) => linked(net, ref(id, k))).filter((x) => x?.el.kind === 'duct').map((x) => x.el.line)) : [];
  };
  const spot = (id) => {
    const el = net.els[id];
    return el ? (el.at ? [el.at[0], el.at[1], high] : el.kind === 'duct' ? [(el.c.a.pos[0] + el.c.b.pos[0]) / 2, (el.c.a.pos[1] + el.c.b.pos[1]) / 2, el.c.a.pos[2] ?? high] : null) : null;
  };
  for (const p of netProblems(net, { rules })) {
    if (!SHOWN.has(p.code)) continue;
    const runs = [...new Set(p.ids.flatMap(lines))];
    out.push({
      key: `model:${placeKey(net, p)}`,
      kind: 'connection',
      sev: p.sev === 'error' || p.code === 'tap-overlap' ? 'error' : 'warn',
      text: p.text,
      sub: p.code === 'system' ? 'Two systems joined: one of them is drawn or read wrong (Disconnect it, then connect it where it goes)' : p.code === 'tap-overlap' ? 'Move the tap along its main, or the fitting beside it' : '',
      at: p.ids.map(spot).find(Boolean) || null,
      items: runs.map((r) => `run:${r}`),
    });
  }
  const ids = new Set(job.runs.map((r) => r.id));
  for (const f of job.flags || []) {
    if (!f.startsWith(OPENED)) continue;
    const text = f.slice(OPENED.length);
    const named = text.split(/[\s,'()]+/).filter((x) => ids.has(x)).map((x) => `run:${x}`);
    const run = job.runs.find((x) => `run:${x.id}` === named[0]);
    const where = run ? [run.pts[0][0], run.pts[0][1], run.segs[0].z ?? high] : null;
    out.push({ key: `modelnote:${text}`, kind: 'connection', sev: 'info', text, sub: 'The takeoff named nothing here: AlmostCAD connected it when it was opened (check it)', at: where, items: [...new Set(named)] });
  }
  return out;
}
