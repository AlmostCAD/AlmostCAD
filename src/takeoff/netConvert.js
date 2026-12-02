// Reading a takeoff into the fitting net and writing the net back as a takeoff (pure, Node-tested; fittingNet.js is the
// net itself). Read once when a takeoff opens: the connections the takeoff stores are taken as they are, the rest are
// found by the rules' distances (fittingModel.json `match`) and every guess is written down as a note.
import { NODE_KINDS, END_KINDS, dist2, newNet, ref, splitRef, addEl, conn, link, linked, ducts, posAt, project, freeSide, nodeKind, chains } from './fittingNet.js';
import RULES from './fittingModel.json' with { type: 'json' };

const RUN_KEYS = new Set(['id', 'sys', 'pts', 'segs', 'start', 'end', 'fit', 'acc']);
const copy = (x) => structuredClone(x);

// What an end said besides its kind (a note, a mark ...), or undefined when it said nothing more.
function extras(obj, skip) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) if (!skip.includes(k) && v != null && v !== '') out[k] = copy(v);
  return Object.keys(out).length ? out : undefined;
}

/**
 * Read a takeoff (job.js's JOB) into a net. Connections the takeoff stores are taken as they are; the rest are found
 * once, by the rules' distances, and every guess is a note ('guess', 'far') - what cannot be placed stays as it was
 * on the connector (`x`) with a 'kept' note, so writing the net back loses nothing.
 */
export function netFromJob(job, { rules = RULES } = {}) {
  const m = rules.match;
  const net = newNet();
  const note = (kind, text, ids = []) => net.notes.push({ kind, text, ids });
  net.base = copy({ ...job, runs: undefined });
  delete net.base.runs;
  const ductsOf = new Map();
  job.runs.forEach((r, i) => {
    const meta = {};
    for (const [k, v] of Object.entries(r)) if (!RUN_KEYS.has(k)) meta[k] = copy(v);
    net.lines[r.id] = { id: r.id, ord: i, meta };
    const made = [];
    for (let k = 0; k < r.segs.length; k++) {
      const seg = r.segs[k];
      const d = addEl(net, {
        kind: 'duct',
        line: r.id,
        sys: r.sys,
        size: copy(seg.size),
        // (its wall: double wall, lined - kept through every edit)
        ...(seg.wall ? { wall: seg.wall } : {}),
        c: {
          a: { pos: [r.pts[k][0], r.pts[k][1], seg.z ?? null], link: null },
          b: { pos: [r.pts[k + 1][0], r.pts[k + 1][1], seg.z ?? null], link: null },
        },
      });
      made.push(d);
      if (k > 0) {
        const j = addEl(net, { kind: 'coupling', line: r.id, at: [r.pts[k][0], r.pts[k][1]], c: { a: { link: null }, b: { link: null } } });
        if (r.fit?.[k]) j.fit = copy(r.fit[k]);
        link(net, ref(made[k - 1].id, 'b'), ref(j.id, 'a'));
        link(net, ref(j.id, 'b'), ref(d.id, 'a'));
        j.kind = nodeKind(made[k - 1], d, rules);
      }
    }
    const last = r.pts.length - 1;
    if (r.fit?.[0] || r.fit?.[last]) {
      net.lines[r.id].endFit = {
        ...(r.fit[0] ? { start: copy(r.fit[0]) } : {}),
        ...(r.fit[last] ? { end: copy(r.fit[last]) } : {}),
      };
    }
    for (const a of r.acc || []) {
      const hit = nearestDuct(made, a.xy);
      if (!hit) continue;
      const { xy, ...rest } = a;
      (hit.d.acc ||= []).push({ t: hit.on.t, off: hit.on.off, ...copy(rest) });
    }
    ductsOf.set(r.id, made);
  });
  const vavEls = new Map();
  const termEls = new Map();
  // (round 7: a dual duct terminal's hot deck inlet is a connector of its own - every box has it, linked or not)
  for (const v of job.vavs || []) vavEls.set(v.tag, addEl(net, { kind: 'vav', tag: v.tag, c: { in: { link: null }, hot: { link: null }, out: { link: null } } }));
  for (const t of job.terminals || []) termEls.set(t.tag, addEl(net, { kind: 'terminal', tag: t.tag, c: { n: { link: null } } }));
  const endPos = (r, which) => (which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1]);
  const endRef = (r, which) => {
    const ds = ductsOf.get(r.id);
    return which === 'start' ? ref(ds[0].id, 'a') : ref(ds[ds.length - 1].id, 'b');
  };
  const keep = (at, end, text, ids) => {
    conn(net, at).conn.x = copy(end);
    note('kept', text, ids);
  };
  const teeEnds = [];
  for (const r of job.runs) {
    for (const which of ['start', 'end']) {
      const e = r[which] || { k: 'open' };
      const from = endRef(r, which);
      const p = endPos(r, which);
      if (e.k === 'open') {
        const x = extras(e, ['k']);
        if (x) conn(net, from).conn.x = x;
      } else if (END_KINDS.has(e.k)) {
        const el = addEl(net, { kind: e.k, at: [p[0], p[1]], c: { a: { link: null } } });
        const x = extras(e, ['k']);
        if (x) el.x = x;
        link(net, from, ref(el.id, 'a'));
        if (e.k === 'drop' && e.grille && termEls.has(e.grille) && !termEls.get(e.grille).c.n.link) {
          el.c.g = { link: null };
          link(net, ref(el.id, 'g'), ref(termEls.get(e.grille).id, 'n'));
        }
      } else if (e.k === 'vav_in' || e.k === 'vav_out') {
        const port = e.k === 'vav_in' ? (e.deck === 'hot' ? 'hot' : 'in') : 'out';
        let tag = e.tag || null;
        if (!tag) {
          let best = null;
          for (const v of job.vavs || []) if (v.xy && (!best || dist2(v.xy, p) < best.d)) best = { tag: v.tag, d: dist2(v.xy, p) };
          if (best && best.d < m.vavGuessIn) {
            tag = best.tag;
            note('guess', `${r.id}'s ${which} is taken as ${port === 'in' ? 'the inlet of' : 'leaving'} ${tag}, the nearest box (it named none)`, [r.id, tag]);
          }
        }
        const box = tag && vavEls.get(tag);
        if (!box) keep(from, e, `${r.id}'s ${which} goes to a box that is not in the takeoff${tag ? ` (${tag})` : ''}: kept as it was`, [r.id]);
        else if (box.c[port].link) keep(from, e, `${r.id}'s ${which} goes to ${tag}'s ${port === 'in' ? 'inlet' : port === 'hot' ? 'hot deck inlet' : 'outlet'}, which another duct already has: kept as it was`, [r.id, tag]);
        else {
          link(net, from, ref(box.id, port));
          const x = extras(e, ['k', 'tag', 'deck']);
          if (x) conn(net, from).conn.x = x;
        }
      } else if (e.k === 'tap') {
        const host = ductsOf.get(e.on);
        const hit = host && nearestDuct(host, p);
        if (!hit || e.on === r.id) {
          keep(from, e, `${r.id}'s ${which} taps onto ${e.on || 'nothing'}, which ${e.on === r.id ? 'is itself' : 'is not in the takeoff'}: kept as it was`, [r.id]);
          continue;
        }
        const slack = hit.d.size.w / 2 + m.hostSlackIn;
        if (hit.on.dist > slack) note('far', `${r.id}'s ${which} taps onto ${e.on} ${Math.round(hit.on.dist)}" from its centerline (more than half its width): placed at the nearest point`, [r.id, e.on]);
        const tap = addTap(net, hit.d, hit.on);
        const x = extras(e, ['k', 'on']);
        if (x) tap.x = x;
        link(net, ref(tap.id, 'b'), from);
      } else if (e.k === 'tee') {
        teeEnds.push({ run: r.id, which, c: from, p, with: e.with || null, x: extras(e, ['k', 'with']) });
      } else keep(from, e, `${r.id}'s ${which} is a "${e.k}" end: kept as it was`, [r.id]);
    }
  }
  groupTees(net, teeEnds, m, note);
  for (const t of job.terminals || []) {
    if (!t.feed) continue;
    const host = ductsOf.get(t.feed.run);
    const hit = host && t.feed.tap && nearestDuct(host, t.feed.tap);
    const term = termEls.get(t.tag);
    if (!hit || !term) {
      note('kept', `${t.tag}'s runout is on ${t.feed.run}, which is not in the takeoff: kept as it was`, [t.tag]);
      continue;
    }
    // (round 7) a diffuser a duct's end already drops to, fed by a runout as well (a reading that reached it both ways):
    // the runout kept as it was, said - the takeoff opens (it would not open at all)
    if (term.c.n.link) {
      note('kept', `${t.tag} is on a duct's end and fed from ${t.feed.run} too: its runout kept as it was`, [t.tag, t.feed.run]);
      continue;
    }
    const { run, tap, ...rest } = t.feed;
    const runout = addEl(net, { kind: 'runout', ...copy(rest), c: { h: { link: null }, n: { link: null } } });
    sideLink(net, hit.d, hit.on, ref(runout.id, 'h'));
    link(net, ref(runout.id, 'n'), ref(term.id, 'n'));
    const baseTerm = net.base.terminals.find((x) => x.tag === t.tag);
    if (baseTerm) delete baseTerm.feed;
  }
  const keptCollars = [];
  for (const c of job.collars || []) {
    const host = ductsOf.get(c.run);
    const hit = host && nearestDuct(host, c.xy);
    if (!hit) {
      keptCollars.push(copy(c));
      note('kept', `${c.grille}'s collar is on ${c.run}, which is not in the takeoff: kept as it was`, [c.grille]);
      continue;
    }
    const el = addEl(net, { kind: 'collar', grille: c.grille, c: { h: { link: null }, n: { link: null } } });
    sideLink(net, hit.d, hit.on, ref(el.id, 'h'));
    const term = termEls.get(c.grille);
    if (term && !term.c.n.link) link(net, ref(el.id, 'n'), ref(term.id, 'n'));
    keptCollars.push({ ref: el.id });
  }
  net.base.collars = keptCollars;
  return net;
}

// The straight (of a list) plan point `p` is nearest, with where it falls on it.
function nearestDuct(list, p) {
  let best = null;
  for (const d of list) {
    const on = project(d, p);
    if (!best || on.dist < best.on.dist - 1e-9) best = { d, on };
  }
  return best;
}

// A side connector on a straight, joined to `other`; returns its name.
function sideLink(net, duct, on, other) {
  const name = freeSide(duct);
  duct.c[name] = { side: true, t: on.t, off: on.off, link: null };
  link(net, ref(duct.id, name), other);
  return name;
}

/** A tap on a straight's side at `on` (project's answer); its branch end (c.b) is free. */
export function addTap(net, duct, on) {
  const tap = addEl(net, { kind: 'tap', at: [on.at[0], on.at[1]], c: { h: { link: null }, b: { link: null } } });
  sideLink(net, duct, on, ref(tap.id, 'h'));
  return tap;
}

// The tee ends of a takeoff become tees: the ends a tee names (`with`) are joined to the nearest such end of that
// run within the rules' distance; an end that names no one is joined to the nearest unjoined end (a 'guess' note).
function groupTees(net, ends, m, note) {
  const group = ends.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  const join = (a, b) => {
    group[find(a)] = find(b);
  };
  const named = new Set();
  ends.forEach((e, i) => {
    for (const other of e.with || []) {
      let best = -1;
      ends.forEach((f, j) => {
        if (j !== i && f.run === other && (best < 0 || dist2(f.p, e.p) < dist2(ends[best].p, e.p))) best = j;
      });
      if (best >= 0 && dist2(ends[best].p, e.p) <= m.teeGroupIn) {
        join(i, best);
        named.add(i);
        named.add(best);
      }
    }
  });
  ends.forEach((e, i) => {
    if (named.has(i)) return;
    let best = -1;
    ends.forEach((f, j) => {
      if (j !== i && find(j) !== find(i) && dist2(f.p, e.p) <= m.teeGroupIn && (best < 0 || dist2(f.p, e.p) < dist2(ends[best].p, e.p))) best = j;
    });
    if (best >= 0) {
      join(i, best);
      note('guess', `${e.run}'s ${e.which} is a tee that names no other duct: joined to ${ends[best].run}'s, ${Math.round(dist2(ends[best].p, e.p))}" away`, [e.run, ends[best].run]);
    }
  });
  const groups = new Map();
  ends.forEach((e, i) => {
    const g = find(i);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(e);
  });
  for (const members of groups.values()) {
    if (members.length < 2) {
      const only = members[0];
      conn(net, only.c).conn.x = { k: 'tee', ...(only.with ? { with: only.with.slice() } : {}), ...(only.x || {}) };
      note('kept', `${only.run}'s ${only.which} is a tee with no other duct at it: kept as it was`, [only.run]);
      continue;
    }
    const first = members.find((u) => u.with?.length) || members[0];
    const tee = addEl(net, { kind: 'tee', at: [first.p[0], first.p[1]], c: {}, px: {} });
    members.forEach((u, i) => {
      tee.c[`p${i}`] = { link: null };
      link(net, ref(tee.id, `p${i}`), u.c);
      if (u.x) tee.px[`p${i}`] = u.x;
    });
    if (!Object.keys(tee.px).length) delete tee.px;
  }
}

/** Write a net back as the takeoff (job.js's JOB): every line a run, its ends from what they are joined to. */
export function jobFromNet(net) {
  const job = copy(net.base);
  const lineName = new Map();
  const out = [];
  const taken = new Set();
  const chs = chains(net);
  for (const ch of chs) {
    let name = ch.ducts[0].line;
    if (taken.has(name)) {
      let k = 2;
      while (taken.has(`${name}~${k}`) || net.lines[`${name}~${k}`]) k++;
      name = `${name}~${k}`;
      net.notes.push({ kind: 'kept', text: `two lines were both called ${ch.ducts[0].line}: one is written as ${name}`, ids: [name] });
    }
    taken.add(name);
    for (const d of ch.ducts) lineName.set(d.id, name);
  }
  for (const ch of chs) {
    const first = ch.ducts[0];
    const id = lineName.get(first.id);
    const rec = net.lines[first.line] || { meta: {} };
    const pts = [[first.c.a.pos[0], first.c.a.pos[1]], ...ch.ducts.map((d) => [d.c.b.pos[0], d.c.b.pos[1]])];
    const run = {
      id,
      sys: first.sys,
      pts,
      segs: ch.ducts.map((d) => ({ size: copy(d.size), z: d.c.a.pos[2] ?? null, ...(d.wall ? { wall: d.wall } : {}) })),
      ...copy(rec.meta),
    };
    run.start = endOf(net, ref(first.id, 'a'), lineName);
    run.end = endOf(net, ref(ch.ducts[ch.ducts.length - 1].id, 'b'), lineName);
    const fit = {};
    ch.nodes.forEach((n, i) => {
      if (n.fit && Object.keys(n.fit).length) fit[i + 1] = copy(n.fit);
    });
    if (rec.endFit?.start) fit[0] = copy(rec.endFit.start);
    if (rec.endFit?.end) fit[pts.length - 1] = copy(rec.endFit.end);
    if (Object.keys(fit).length) run.fit = fit;
    const acc = [];
    for (const d of ch.ducts) {
      for (const a of d.acc || []) {
        const { t, off, ...rest } = a;
        acc.push({ xy: posAt(d, { t, off }), ...copy(rest) });
      }
    }
    if (acc.length) run.acc = acc;
    out.push(run);
  }
  job.runs = out;
  const hostOf = (el) => {
    const h = linked(net, ref(el.id, 'h'));
    return h && h.el.kind === 'duct' ? { duct: h.el, xy: posAt(h.el, h.conn) } : null;
  };
  for (const el of Object.values(net.els)) {
    if (el.kind !== 'runout') continue;
    const n = linked(net, ref(el.id, 'n'));
    const host = hostOf(el);
    const term = n && job.terminals.find((t) => t.tag === n.el.tag);
    if (!term || !host) continue;
    const { id: elId, kind, c, ...rest } = el;
    term.feed = { run: lineName.get(host.duct.id), tap: host.xy, ...copy(rest) };
  }
  job.collars = (net.base.collars || [])
    .map((c) => {
      if (!c.ref) return copy(c);
      const el = net.els[c.ref];
      const host = el && hostOf(el);
      return host ? { grille: linked(net, ref(el.id, 'n'))?.el.tag || el.grille, run: lineName.get(host.duct.id), xy: host.xy } : null;
    })
    .filter(Boolean);
  const refd = new Set((net.base.collars || []).map((c) => c.ref).filter(Boolean));
  for (const el of Object.values(net.els)) {
    if (el.kind !== 'collar' || refd.has(el.id)) continue;
    const host = hostOf(el);
    const n = linked(net, ref(el.id, 'n'));
    if (host) job.collars.push({ grille: n?.el.tag || el.grille, run: lineName.get(host.duct.id), xy: host.xy });
  }
  return job;
}

// A run end, from what the connector is joined to.
function endOf(net, endRef, lineName) {
  const c = conn(net, endRef);
  const other = linked(net, endRef);
  if (!other) return { k: 'open', ...copy(c.conn.x || {}) };
  const el = other.el;
  if (END_KINDS.has(el.kind)) {
    const end = { k: el.kind, ...copy(el.x || {}) };
    if (el.kind === 'drop') {
      const g = el.c.g && linked(net, ref(el.id, 'g'));
      if (g) end.grille = g.el.tag;
    }
    return end;
  }
  if (el.kind === 'vav') return other.name === 'out' ? { k: 'vav_out', tag: el.tag, ...copy(c.conn.x || {}) } : { k: 'vav_in', tag: el.tag, ...(other.name === 'hot' ? { deck: 'hot' } : {}), ...copy(c.conn.x || {}) };
  if (el.kind === 'tap') {
    const h = linked(net, ref(el.id, 'h'));
    return { k: 'tap', on: h ? lineName.get(h.el.id) : undefined, ...copy(el.x || {}) };
  }
  if (el.kind === 'tee') {
    const withs = [];
    for (const [name, cc] of Object.entries(el.c)) {
      if (name === other.name || !cc.link) continue;
      const [id] = splitRef(cc.link);
      if (lineName.has(id)) withs.push(lineName.get(id));
    }
    return { k: 'tee', ...(withs.length ? { with: withs } : {}), ...copy(el.px?.[other.name] || {}) };
  }
  return NODE_KINDS.has(el.kind) ? { k: 'open' } : { k: 'open' };
}
