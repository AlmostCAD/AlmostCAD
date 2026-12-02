// Which system (supply, return, exhaust...) each duct run belongs to - decided down the tree of taps, main to branch,
// not run by run (engine 1.5). On a real set: return runouts branching off a return
// main were called exhaust (their grille's scheduled service, or a carry-over), and the takeoff then refused to connect
// them. A branch off a main IS the main's system unless its own label says otherwise: the main is the strongest
// evidence there is for everything tapped into it.
//
// Evidence for one run, strongest first:
//   label    a size tag on the run itself names the service (12"x10" RA)
//   vav      the run is a VAV box's inlet or outlet -> supply
//   main     the first run up its chain of taps that is labelled or a VAV box's: the branch takes the main's system
//   device   the air device at its end, as the air device schedule has it (SUPPLY / RETURN / EXHAUST)
//   tag      no schedule line for it: the device tag's own letters (S3 supply, R4 / RG return, E1 exhaust, T transfer;
//            engine 1.11 - plans that tag their grilles by type with no schedule letter to match), as strong as device
//   tree     no label anywhere up the chain: the vote of the whole tree it hangs in (devices, symbols, carry-overs) -
//            unless that vote is a close call (the runner-up at 3/4 of the winner or more: a supply and a return tree
//            read as one), which decides nothing (engine 1.11)
//   carried  what a neighbour carried across a joint
//   symbol   the device's symbol alone (an X = supply, one diagonal = return)
//   default  nothing at all: supply, and weak
// A run whose device or carry-over disagrees with its main is flagged, never capped off: the tap stays and the
// reviewer sees why (a supply diffuser's runout tapped into a return main is a misread tap, and that is the thing to
// fix). Only two LABELLED systems meeting at a tap are capped: a join the reading got wrong (a 28x28 RA riser read
// as tapping a 36/28 SA main).
//
//   assignSystems(runs, { runOfStretch, devSys, vavLike }) -> runs mutated: sys, sysStrong, sysWhy, sysFlags, parent
// Pure: runs as settlePlan builds them ({ sysL, sysC, startL, endL, raw.stretches, lenFt }).

const SYS_WORD = { SA: 'supply', RA: 'return', EA: 'exhaust', TA: 'transfer', OA: 'outside air' };
export const sysWord = (s) => SYS_WORD[s] || s || '?';
export const WEIGHT = { device: 2, tag: 2, carried: 1, symbol: 1 };

/**
 * An air device tag's system by its own letters, for a tag no schedule line matches: S, SD, SG, SR, CD, LD supply; R,
 * RG, RR, RD return; E, EG, ER, EX exhaust; T, TG, TR transfer - with a number after (S3, RG-1, E1A). Else null.
 */
export function sysOfTag(letter) {
  const t = String(letter || '').toUpperCase();
  // (round 7: a type mark with two numbers - S2-4, E3-1, R2-2 - as one with one)
  const of = (pre) => new RegExp(`^(?:${pre})(?:-?\\d+[A-Z]?(?:-\\d+[A-Z]?)?)?$`).test(t);
  if (of('S|SD|SG|SR|CD|LD')) return 'SA';
  if (of('R|RG|RR|RD')) return 'RA';
  if (of('E|EG|ER|EX')) return 'EA';
  if (of('T|TG|TR')) return 'TA';
  return null;
}

/** How a run's air device says its system, in words: "its air device is scheduled supply", "its device's tag reads...". */
function devSays(dev) {
  if (dev.how === 'device') return `its air device is scheduled ${sysWord(dev.sys)}`;
  if (dev.how === 'tag') return `its device's tag${dev.tag ? ` (${dev.tag})` : ''} reads ${sysWord(dev.sys)}`;
  return `its device's symbol reads ${sysWord(dev.sys)}`;
}

/** The run a tap at `l` goes into (null when none). */
function tapParent(l, runOfStretch) {
  return l?.kind === 'tap' && l.stretch != null ? runOfStretch.get(l.stretch) || null : null;
}

/**
 * runs: settlePlan's runs. opts: runOfStretch (Map stretch index -> run), devSys(run) -> { sys, how: 'device' | 'tag' |
 * 'symbol', tag? } | null (the scheduled service of the air device at its end, else its tag's letters, else what its
 * symbol says), vavLike(run) -> bool (a VAV box's inlet or outlet).
 */
export function assignSystems(runs, { runOfStretch, devSys = () => null, vavLike = () => false } = {}) {
  // the taps: each run's parent (the run it taps into)
  for (const r of runs) {
    const l = r.startL?.kind === 'tap' ? r.startL : r.endL?.kind === 'tap' ? r.endL : null;
    const p = tapParent(l, runOfStretch);
    r.parent = p && p !== r ? p : null;
  }
  const own = new Map();
  for (const r of runs) {
    const d = devSys(r);
    own.set(r, { label: r.sysL || null, vav: vavLike(r), dev: d?.sys ? d : null, carried: r.sysC || null });
  }
  // up the chain of taps to the first run that is labelled or a VAV box's (a loop or a long chain stops)
  const mainOf = (r) => {
    let q = r.parent, guard = 0;
    const seen = new Set([r]);
    while (q && guard++ < 30 && !seen.has(q)) {
      seen.add(q);
      const o = own.get(q);
      if (o.label) return { run: q, sys: o.label, how: 'label' };
      if (o.vav) return { run: q, sys: 'SA', how: 'vav' };
      q = q.parent;
    }
    return null;
  };
  // the tree each run hangs in (its topmost parent) and the vote of that tree's weaker evidence
  const rootOf = (r) => {
    let q = r, guard = 0;
    const seen = new Set();
    while (q.parent && guard++ < 30 && !seen.has(q)) { seen.add(q); q = q.parent; }
    return q;
  };
  const trees = new Map();
  for (const r of runs) {
    const root = rootOf(r);
    const t = trees.get(root) || { runs: [], votes: {} };
    t.runs.push(r);
    const o = own.get(r);
    if (o.dev) t.votes[o.dev.sys] = (t.votes[o.dev.sys] || 0) + (WEIGHT[o.dev.how] ?? WEIGHT.device);
    if (o.carried) t.votes[o.carried] = (t.votes[o.carried] || 0) + WEIGHT.carried;
    trees.set(root, t);
  }
  const treeSys = (r) => {
    const t = trees.get(rootOf(r));
    const sorted = Object.entries(t.votes).sort((a, b) => b[1] - a[1]);
    return sorted[0] ? { sys: sorted[0][0], score: sorted[0][1], next: sorted[1] ? { sys: sorted[1][0], score: sorted[1][1] } : null, n: t.runs.length } : null;
  };
  for (const r of runs) {
    const o = own.get(r);
    const flags = [];
    let sys = null, from = 'default', main = null, strong = false;
    if (o.label) { sys = o.label; from = 'label'; strong = true; } else if (o.vav) { sys = 'SA'; from = 'vav'; strong = true; } else {
      main = mainOf(r);
      if (main) {
        sys = main.sys; from = 'main'; strong = true;
        if (o.dev && o.dev.sys !== sys) flags.push(o.dev.how === 'symbol' ? `${devSays(o.dev)}; it branches off {main}, ${sysWord(sys)}` : `${devSays(o.dev)}; it branches off {main}, ${sysWord(sys)}: check the tap`);
        else if (o.carried && o.carried !== sys) flags.push(`a neighbor carried ${sysWord(o.carried)}; it branches off {main}, ${sysWord(sys)}`);
      } else if (o.dev?.how === 'device' || o.dev?.how === 'tag') {
        sys = o.dev.sys; from = o.dev.how; strong = true;
      } else {
        const t = treeSys(r);
        // a tree whose evidence is split about evenly (the runner-up at 3/4 of the winner or more) is most often a supply
        // and a return tree the reading joined: its vote decides nothing for a run without evidence of its own
        const closeCall = t && t.next && t.next.score >= 0.75 * t.score;
        if (t && t.n > 1 && t.score > 0 && !closeCall) {
          sys = t.sys; from = 'tree'; strong = t.score >= WEIGHT.device;
          if (o.dev && o.dev.sys !== sys) flags.push(`${devSays(o.dev)}; its tree is ${sysWord(sys)}`);
          if (o.carried && o.carried !== sys) flags.push(`a neighbor carried ${sysWord(o.carried)}; its tree is ${sysWord(sys)}`);
        } else {
          if (o.carried) { sys = o.carried; from = 'carried'; } else if (o.dev) { sys = o.dev.sys; from = 'symbol'; } else { sys = 'SA'; from = 'default'; }
          if (closeCall && t.n > 1) flags.push(`its tree's system is a close call (${sysWord(t.sys)} ${t.score} to ${sysWord(t.next.sys)} ${t.next.score}); ${from === 'carried' ? `a neighbor carried ${sysWord(sys)}` : from === 'symbol' ? `its device's symbol reads ${sysWord(sys)}` : `it is ${sysWord(sys)} by default`}`);
        }
      }
    }
    r.sys = sys;
    r.sysStrong = strong ? sys : null;
    r.sysMain = main ? main.run : null;
    r.sysWhy = { from, ...(main ? { mainHow: main.how } : {}), evidence: { label: o.label, vav: o.vav, device: o.dev ? { sys: o.dev.sys, how: o.dev.how } : null, carried: o.carried } };
    r.sysFlags = flags;
  }
  // two runs each LABELLED for another system meeting at a tap: a join the reading got wrong - capped, to check
  for (const r of runs) {
    for (const side of ['startL', 'endL']) {
      const l = r[side];
      const p = tapParent(l, runOfStretch);
      if (!p || p === r) continue;
      if (own.get(r).label && own.get(p).label && own.get(r).label !== own.get(p).label) {
        r[side] = { ...l, kind: 'cap', crossSys: p };
        r.crossSys = true;
      }
    }
  }
  return runs;
}

/**
 * The validator over settled runs (what the eval counts): every branch tapped into a main carries the main's system
 * unless labelled otherwise. -> [{ run, parent, got, expected, why }] (empty = clean).
 */
export function systemConflicts(runs) {
  const out = [];
  for (const r of runs) {
    const p = r.parent;
    if (!p || !p.sys || r.sys === p.sys) continue;
    if (r.sysWhy?.from === 'label' || r.sysWhy?.from === 'vav') continue;
    out.push({ run: r.id, parent: p.id, got: r.sys, expected: p.sys, why: r.sysWhy?.from || '?' });
  }
  return out;
}
