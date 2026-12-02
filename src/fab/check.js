// Fab check: the kernel's measurements (src/kernel/fab/analyze.js) judged against the published rules (rules.json)
// and the shop's machines (prefs.fab). Pure: no DOM, no kernel, unit tested in Node.
//
//   runChecks({bodies, hits, cutList, names, machines, stick, fmt, fmtLen}) ->
//     {issues: [{key, rule, sev: 'error' | 'warn' | 'info', title, text, bodies: [id], at: [x, y, z] | null, verify}],
//      summary: {errors, warnings, infos, parts, checked: {sheet, plate, part, frame}, machines: {...}, die}}
import { FlatModel, median } from './flat2d.js';
import {
  FAB_RULES, materialClass, materialLabel, processLabel, machineLabel, dieFor, estimateDie, holeLimits, bendLimits, apexSetback, hemKind,
  boltEdgeMin, boltSpacingMin, tonsPerFoot, shearLimit, engagementMin, protrusionLimits,
} from './rules.js';
import { threadOf, normalizeSpec, partGeom, partRow, inchText } from '../parts/catalog.js';

const R = FAB_RULES.rules;
const SEV_ORDER = { error: 0, warn: 1, info: 2 };
const THREADED = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw']);

const defFmt = (v) => `${(Math.round(v * 1000) / 1000).toFixed(3)}"`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cutWord = (p) => (p === 'punch' ? 'punch' : `${processLabel(p).toLowerCase()} cut`);
const machineWord = (p) => machineLabel(p).toLowerCase();

/** Point midway along a 3D line. */
const mid3 = (l) => (l ? [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2, (l[0][2] + l[1][2]) / 2] : null);
/** A flat's 2D point back in the body's space when it has a frame (plates: the flat is the body's own face). */
const flatTo3 = (flat, p) => {
  const f = flat?.frame;
  if (!f || !p) return null;
  return [0, 1, 2].map((i) => f.o[i] + f.x[i] * p[0] + f.y[i] * p[1]);
};

/** Thickness of a library part in a stack (washer T, nut H). */
function stackThickness(p) {
  try {
    const g = partGeom(normalizeSpec({ family: p.family, size: p.size, length: p.length ?? undefined, material: p.material, variant: p.variant ?? undefined }));
    return g.kind === 'hexnut' ? g.H : g.T || 0;
  } catch { return 0; }
}

export function runChecks({ bodies = [], hits = null, cutList = [], names = new Map(), machines, stick = null, fmt = defFmt, fmtLen = null, process = null }) {
  const issues = [];
  // the cutting machines in use, the main one first (none entered: the published default process)
  const inUse = process ? [] : (machines?.inUse || []);
  const procs = process ? [process] : inUse.length ? [...new Set(inUse.map((c) => c.process))] : [machines?.process || FAB_RULES.defaultProcess];
  const proc = procs[0];
  const tables = inUse.filter((c) => c.x);
  // machine sizes read in feet and inches (10'-0"), thicknesses and sheet sizes in decimals
  const mfmt = (v) => (fmtLen && v >= 12 - 1e-9 ? fmtLen(v) : fmt(v));
  const tableSize = (c) => `${mfmt(c.y)} × ${mfmt(c.x)}`;
  const nameOf = (id) => names.get(id) || bodies.find((b) => b.id === id)?.name || id;
  const add = (rule, sev, ids, text, at, key, title = null) => {
    issues.push({
      key: `${rule}|${ids.join(',')}|${key ?? ''}`, rule, sev, title: title || R[rule]?.title || (rule === 'flat' ? 'Not checked' : rule), text,
      bodies: ids, at: at || null, verify: !!R[rule]?.verify,
    });
  };
  const counts = { sheet: 0, plate: 0, part: 0, frame: 0 };
  let estimated = false;
  const plates = [];

  // ---------------------------------------------------------------- sheet metal and plates (flat outlines)
  for (const b of bodies) {
    if (b.kind !== 'sheet' && b.kind !== 'plate') continue;
    if (b.error || !b.flat) {
      if (b.kind === 'sheet') add('flat', 'info', [b.id], `The flat pattern could not be made (${b.error || 'no outline'}), so the sheet metal checks did not run on this part`, null);
      continue;
    }
    counts[b.kind]++;
    const F = new FlatModel(b.flat);
    const T = b.kind === 'sheet' ? b.sheet.T : b.T;
    const cls = materialClass(b.kind === 'sheet' ? b.sheet.material : 'steel');
    const lims = procs.map((p) => ({ p, lim: holeLimits({ T, cls, process: p }) }));
    const lim = lims[0].lim; // edge and web limits are the same for every process
    const holeAt = (H) => H.at3 || flatTo3(b.flat, H.c);
    const holeWord = (H) => (H.kind === 'round' ? `${fmt(H.width)} hole` : H.kind === 'slot' ? `${fmt(H.width)} slot` : `cut-out (${fmt(H.width)} wide)`);
    if (b.kind === 'plate') plates.push({ b, F });

    // holes: size for the cutting machines, distance to the edge, webs
    F.holes.forEach((H) => {
      if (H.width < lims[0].lim.minHoleWarn - 1e-6) {
        // too small for the main machine: another machine in use may cut it clean
        const clean = lims.find((x) => H.width >= x.lim.minHoleWarn - 1e-6);
        const best = lims.reduce((a, x) => (x.lim.minHoleError < a.lim.minHoleError ? x : a));
        const bestWarn = lims.reduce((a, x) => (x.lim.minHoleWarn < a.lim.minHoleWarn ? x : a));
        if (clean) add('minHole', 'info', [b.id], `${holeWord(H)} in ${fmt(T)} material: too small to ${cutWord(lims[0].p)} clean — cut this part on the ${machineWord(clean.p)}`, holeAt(H), `h${H.i}`, `Cut it on the ${machineWord(clean.p)}`);
        else if (H.width < best.lim.minHoleError - 1e-6) add('minHole', 'error', [b.id], `${holeWord(H)} in ${fmt(T)} material: too small to ${cutWord(best.p)} (${fmt(best.lim.minHoleError)} at least)${H.kind === 'round' ? ' — drill it' : ''}`, holeAt(H), `h${H.i}`);
        else add('minHole', 'warn', [b.id], `${holeWord(H)} in ${fmt(T)} material: ${processLabel(bestWarn.p).toLowerCase()} cuts a clean hole from ${fmt(bestWarn.lim.minHoleWarn)}`, holeAt(H), `h${H.i}`);
      }
      if (b.kind !== 'sheet') return;
      const e = F.holeEdge(H.i).d;
      if (e < lim.edgeError - 1e-6) add('holeToEdge', 'error', [b.id], `${holeWord(H)} is ${fmt(Math.max(e, 0))} from the edge; leave at least ${fmt(lim.edgeError)}`, holeAt(H), `h${H.i}`);
      else if (e < lim.edgeWarn - 1e-6) add('holeToEdge', 'warn', [b.id], `${holeWord(H)} is ${fmt(e)} from the edge; ${fmt(lim.edgeWarn)} is the safe minimum`, holeAt(H), `h${H.i}`);
    });
    if (b.kind === 'sheet') {
      for (let i = 0; i < F.holes.length; i++) {
        for (let j = i + 1; j < F.holes.length; j++) {
          const A = F.holes[i], B = F.holes[j];
          // quick reject on the hole centres
          const reach = Math.max(...A.poly.map((p) => Math.hypot(p[0] - A.c[0], p[1] - A.c[1]))) + Math.max(...B.poly.map((p) => Math.hypot(p[0] - B.c[0], p[1] - B.c[1])));
          if (Math.hypot(A.c[0] - B.c[0], A.c[1] - B.c[1]) - reach > lim.webWarn) continue;
          const web = F.holeWeb(i, j);
          if (web < lim.webError - 1e-6) add('holeToHole', 'error', [b.id], `Web between two holes is ${fmt(Math.max(web, 0))}; leave at least ${fmt(lim.webError)}`, holeAt(A), `h${i}-${j}`);
          else if (web < lim.webWarn - 1e-6) add('holeToHole', 'warn', [b.id], `Web between two holes is ${fmt(web)}; ${fmt(lim.webWarn)} is the safe minimum`, holeAt(A), `h${i}-${j}`);
        }
      }
    }

    // machines: the cutting tables, the shear
    const w = F.size.w, h = F.size.h;
    const fits = (c) => (w <= c.x + 1e-6 && h <= c.y + 1e-6) || (w <= c.y + 1e-6 && h <= c.x + 1e-6);
    if (tables.length && !fits(tables[0])) {
      const main = tables[0];
      const other = tables.find(fits);
      if (other) {
        add('table', 'info', [b.id], `Blank ${fmt(w)} × ${fmt(h)} is too big for the ${tableSize(main)} ${machineWord(main.process)}: cut it on the ${tableSize(other)} ${machineWord(other.process)}`, null, 'fit', `Cut it on the ${machineWord(other.process)}`);
      } else {
        const idle = (machines?.cutters || []).find((c) => !c.on && c.x && fits(c));
        add('table', 'error', [b.id], `Blank ${fmt(w)} × ${fmt(h)} doesn't fit ${tables.map((c) => `the ${tableSize(c)} ${machineWord(c.process)}`).join(' or ')}${idle ? `; it fits the ${machineWord(idle.process)} once it's in use` : ''}`,
          null, 'fit', `Too big for the ${tables.length === 1 ? machineWord(main.process) : 'tables'}`);
      }
    }
    const sh = machines?.shear;
    const rect = !F.holes.length && b.flat.outer.length === 4 && b.flat.outer.every((s) => s.type === 'line');
    if (sh && rect) {
      if (sh.mild) {
        const L = shearLimit(sh.mild, cls);
        if (T > L.error + 1e-6) add('shear', 'error', [b.id], `${fmt(T)} ${materialLabel(cls).toLowerCase()} is past what the shear cuts (${fmt(L.error)}; rated ${fmt(sh.mild)} mild steel)`, null);
        else if (T > L.warn + 1e-6) add('shear', 'warn', [b.id], `${fmt(T)} ${materialLabel(cls).toLowerCase()} is near the shear's limit (${fmt(L.warn)}; rated ${fmt(sh.mild)} mild steel)`, null);
      }
      if (sh.length && Math.min(w, h) > sh.length + 1e-6) add('shear', 'error', [b.id], `Blank ${fmt(w)} × ${fmt(h)}: both sides are longer than the ${mfmt(sh.length)} blade`, null);
    }
    if (b.kind !== 'sheet') continue;

    // bends
    const die = dieFor(T, machines?.brake);
    if (die.from === 'estimate') estimated = true;
    const V = die.V;
    const dieWord = die.from === 'shop' ? `the ${fmt(V)} die` : `a ${fmt(V)} die (estimated)`;
    const bends = F.bends.filter((B) => B.angle >= 1 && B.L > T * 0.5);
    const radiusIssues = new Map();
    const corners = new Set();
    const webs = new Set();
    for (const B of bends) {
      const k = B.i;
      const n = k + 1;
      const bl = bendLimits({ T, R: B.R, angle: B.angle, cls, V, dieKnown: die.from === 'shop', ba: B.ba });
      const hem = hemKind(B.angle, B.R, T, B.hem);
      // (0.102.0) a hem of two folds (a double hem, a rope's turn back) has its return past the second fold
      const twoFold = hem === 'double' || (hem === 'rope' && F.bends.some((O) => O !== B && O.hem === 'rope' && (O.hemFold || 1) > 1));
      const at = mid3(B.line3);
      const legs = F.flangeLegs(k);
      for (const side of [-1, 1]) {
        const st = legs[String(side)];
        if (!st.length) continue;
        const vals = st.map((s) => s.d + apexSetback(T, B.R, B.angle) + (s.kind === 'bend' && F.bends[s.other] ? apexSetback(T, F.bends[s.other].R, F.bends[s.other].angle) : 0));
        const leg = median(vals);
        const mid = st[Math.floor(st.length / 2)];
        const markAt = (mid.edge ? (() => { const s = mid.edge.seg; const g = mid.edge.f0 + (mid.edge.f1 - mid.edge.f0) * mid.f; return s.a3 && s.b3 ? s.a3.map((v, i) => v + (s.b3[i] - v) * g) : s.c3 || at; })() : at);
        const toBend = st.filter((s) => s.kind === 'bend').length > st.length / 2;
        if (toBend) {
          const other = st.find((s) => s.kind === 'bend')?.other;
          const wk = [k, other].sort().join('-');
          if (webs.has(wk)) continue;
          webs.add(wk);
        }
        if (hem) {
          // a rolled hem (a curl) has no return; a two-fold hem's return is the free side of its second fold
          if (hem === 'rolled') continue;
          if (twoFold && (B.hemFold || 1) === 1) continue;
          if (twoFold ? toBend : (() => { const otherSide = legs[String(-side)]; return otherSide.length && median(otherSide.map((s) => s.d)) < median(st.map((s) => s.d)); })()) continue;
          // the hem's return is its short side
          if (leg < bl.hemError - 1e-6) add('hem', 'error', [b.id], `Hem return is ${fmt(leg)}; it needs ${fmt(bl.hemWarn)} (4 x T), ${fmt(bl.hemError)} at the very least`, markAt, `b${k}`);
          else if (leg < bl.hemWarn - 1e-6) add('hem', 'warn', [b.id], `Hem return is ${fmt(leg)}; make it ${fmt(bl.hemWarn)} (4 x T)`, markAt, `b${k}`);
          // a teardrop's tail ends its Gap from the sheet: R (1 + cos phi) - tail x sin phi, phi past 180 degrees
          if (hem === 'teardrop' && B.angle > 180) {
            const phi = (B.angle - 180) * Math.PI / 180;
            const opening = B.R * (1 + Math.cos(phi)) - median(st.map((s) => s.d)) * Math.sin(phi);
            if (opening < bl.hemTeardropGap - 1e-6) add('hem', 'warn', [b.id], `Teardrop hem opening is ${fmt(Math.max(opening, 0))}; leave at least ${fmt(bl.hemTeardropGap)} (1/4 x T)`, markAt, `g${k}`);
          }
          continue;
        }
        const what = toBend ? `Leg between bends ${n} and ${(st.find((s) => s.kind === 'bend')?.other ?? 0) + 1}` : `Flange at bend ${n}`;
        if (leg <= bl.flangeError + 1e-6) add('minFlange', 'error', [b.id], `${what} is ${fmt(leg)}: under half of ${dieWord}, the part drops into the die (needs ${fmt(bl.flangeWarn)})`, markAt, `b${k}${side}`);
        else if (leg < bl.flangeWarn - 1e-6) add('minFlange', 'warn', [b.id], `${what} is ${fmt(leg)}; ${dieWord} needs ${fmt(bl.flangeWarn)} (${B.angle > 90.5 ? '110' : '70'}% of the opening)`, markAt, `b${k}${side}`);
      }
      if (hem === 'open' || hem === 'teardrop' || (hem === 'rope' && (B.hemFold || 1) === 1)) {
        if (2 * B.R < bl.hemOpenId - 1e-6) add('hem', 'warn', [b.id], `${hem === 'teardrop' ? 'Teardrop hem' : hem === 'rope' ? 'Rope hem' : 'Open hem'} inside is ${fmt(2 * B.R)}; make it at least ${fmt(bl.hemOpenId)} (1 x T)`, at, `id${k}`);
      }
      // (0.102.0) a curl cracks round a radius under one thickness (an outside radius under 2 x T)
      if (hem === 'rolled' && B.R < bl.hemRolledMin - 1e-6) add('hem', 'warn', [b.id], `Rolled hem inside radius is ${fmt(B.R)}; make it at least ${fmt(bl.hemRolledMin)} (outside radius 2 x T) or the curl may crack`, at, `rr${k}`);
      // holes near this bend
      for (const H of F.holes) {
        const d = F.holeToBend(H.i, k);
        const warnNeed = H.kind === 'round' ? bl.holeWarn : bl.slotWarn;
        if (d < bl.holeError - 1e-6) add('holeToBend', 'error', [b.id], d <= 1e-6 ? `${holeWord(H)} runs into bend ${n}` : `${holeWord(H)} is ${fmt(d)} from bend ${n}'s line; never closer than ${fmt(bl.holeError)}`, holeAt(H), `h${H.i}b${k}`);
        else if (d < warnNeed - 1e-6) add('holeToBend', 'warn', [b.id], `${holeWord(H)} is ${fmt(d)} from bend ${n}'s line; keep it ${fmt(warnNeed)} away${bl.holeWarnBasis === 'die' ? ` (half ${dieWord})` : ''}`, holeAt(H), `h${H.i}b${k}`);
      }
      // reliefs at both ends; corners with other bends
      for (const end of [0, 1]) {
        const rel = F.reliefAt(k, end, { w: bl.reliefWidth, D: bl.reliefDepth });
        const endAt = B.line3 ? B.line3[end] : at;
        if (rel.material.length) add('bendRelief', 'warn', [b.id], `Bend ${n} stops short of the edge without a relief ${fmt(bl.reliefWidth)} wide and ${fmt(bl.reliefDepth)} deep from the bend line: the brake will tear the corner`, endAt, `r${k}-${end}`);
        if (rel.corner >= 0) {
          const ck = [k, rel.corner].sort().join('-');
          if (corners.has(ck)) continue;
          corners.add(ck);
          const O = F.bends[rel.corner];
          const radius = Math.max(bl.cornerRadius, O.R + T);
          const c = F.cornerAt(k, rel.corner, radius);
          if (c && c.material.length) add('bendRelief', 'warn', [b.id], `Corner where bends ${n} and ${rel.corner + 1} meet needs a relief: cut it away within ${fmt(radius)} of the corner`, endAt, `c${ck}`);
        }
      }
      // radius
      if (B.R < bl.minRadius - 1e-6 && !hem) {
        const rk = B.R.toFixed(4);
        const g = radiusIssues.get(rk) || { R: B.R, need: bl.minRadius, bends: [], at };
        g.bends.push(n);
        radiusIssues.set(rk, g);
      }
      // brake
      const br = machines?.brake;
      if (br?.length && B.L > br.length + 1e-6) add('brakeLength', 'error', [b.id], `Bend ${n} is ${fmt(B.L)} long; the brake bends ${mfmt(br.length)}`, at, `b${k}`);
      if (br?.tons && !hem) {
        const tpf = tonsPerFoot(T, V, cls);
        const tons = tpf * (B.L / 12);
        const words = `Bend ${n} needs about ${tons.toFixed(1)} tons (${tpf.toFixed(1)} tons per foot in ${dieWord})`;
        if (tons > br.tons + 1e-9) add('tonnage', 'error', [b.id], `${words}; the brake is ${br.tons} tons`, at, `t${k}`);
        else if (tons > br.tons * (1 - R.tonnage.margin) + 1e-9) add('tonnage', 'warn', [b.id], `${words}: over ${Math.round((1 - R.tonnage.margin) * 100)}% of the ${br.tons}-ton brake`, at, `t${k}`);
        else if (br.length && B.L < R.tonnage.fullLoadShare * br.length) {
          const tpfMax = br.tons / (R.tonnage.fullLoadShare * br.length / 12);
          if (tpf > tpfMax + 1e-9) add('tonnage', 'warn', [b.id], `${words}: more than the ${tpfMax.toFixed(1)} tons per foot a short bend may put on the bed`, at, `t${k}`);
        }
      }
    }
    for (const g of radiusIssues.values()) {
      add('minRadius', 'warn', [b.id], `Inside radius ${fmt(g.R)} at ${g.bends.length === 1 ? `bend ${g.bends[0]}` : `bends ${g.bends.join(', ')}`}; ${materialLabel(cls).toLowerCase()} needs ${fmt(g.need)} or more`, g.at, `R${g.R.toFixed(4)}`);
    }
    for (const w2 of b.flat.warnings || []) add('flat', 'info', [b.id], `Flat pattern: ${w2}`, null, w2);
  }

  // ---------------------------------------------------------------- hardware
  const parts = bodies.filter((b) => b.kind === 'part');
  const stacks = new Map();
  for (const p of parts) {
    if (!stacks.has(p.stack)) stacks.set(p.stack, []);
    stacks.get(p.stack).push(p);
  }
  const material = (id) => {
    const r = bodies.find((x) => x.id === id);
    if (r?.kind === 'sheet') return { cls: materialClass(r.sheet.material), known: true };
    return { cls: 'mild', known: false };
  };
  for (const list of stacks.values()) {
    const screw = list.find((p) => p.part.role === 'part');
    if (!screw) continue;
    counts.part++;
    const P = screw.part;
    const t = threadOf(P.size);
    const at = screw.axis?.o || null;
    if (THREADED.has(P.family) && typeof P.length === 'number' && t?.tpi) {
      const pitch = 1 / t.tpi;
      const nut = list.find((p) => p.part.role === 'nut');
      if (nut && typeof P.grip === 'number') {
        const id = (p) => String(p.id);
        const headW = list.find((p) => p.part.role === 'washer' && /~\d+w$/.test(id(p)));
        const nutW = list.find((p) => p.part.role === 'washer' && /~\d+nw$/.test(id(p)));
        const lock = list.find((p) => p.part.role === 'lock');
        const pro = P.length - (headW ? stackThickness(headW.part) : 0) - P.grip - (nutW ? stackThickness(nutW.part) : 0) - (lock ? stackThickness(lock.part) : 0) - stackThickness(nut.part);
        const lim = protrusionLimits(pitch);
        const threads = pro / pitch;
        const ids = [screw.id, nut.id];
        if (pro < lim.error - 1e-6) add('protrusion', 'error', ids, `${P.name}: the bolt ends ${fmt(-pro)} short of the nut face`, nut.axis?.o || at);
        else if (pro < lim.warn - 1e-6) add('protrusion', 'warn', ids, `${P.name}: only ${threads.toFixed(1)} thread${threads === 1 ? '' : 's'} past the nut; 1 is the minimum, 2 is good practice`, nut.axis?.o || at);
        else if (pro > lim.max + 1e-6) add('protrusion', 'warn', ids, `${P.name}: ${Math.round(threads)} threads stick out past the nut (10 at most)`, nut.axis?.o || at, null, 'Bolt too long');
      } else if (!nut && screw.probe && !screw.probe.bodies.some((x) => x.nut)) {
        // (a McMaster-Carr nut on the screw holds it like the stack's own nut)
        const pr = screw.probe;
        const solid = pr.bodies.filter((x) => x.axis > 1e-3);
        const tapped = pr.bodies.filter((x) => x.axis <= 1e-3 && x.thread > 1e-3);
        if (solid.length) {
          add('engagement', 'warn', [screw.id, ...solid.map((x) => x.id)], `${P.name} has no hole in ${solid.map((x) => nameOf(x.id)).join(', ')}: drill and tap it`, at, null, 'No hole for the screw');
        } else if (tapped.length) {
          const Le = tapped.reduce((a, x) => a + x.thread, 0);
          const main = tapped.reduce((a, x) => (x.thread > a.thread ? x : a), tapped[0]);
          const m = material(main.id);
          const need = engagementMin(pr.d, m.cls);
          if (Le < need - 1e-6) {
            add('engagement', 'warn', [screw.id, main.id], `${P.name}: only ${fmt(Le)} of thread in the tapped hole (${(Le / pitch).toFixed(1)} threads); ${m.known ? materialLabel(m.cls).toLowerCase() : 'steel (material not set)'} needs ${fmt(need)}`, at);
          }
        } else {
          add('engagement', 'warn', [screw.id], `${P.name} has no nut and no tapped hole: nothing holds it`, at, null, 'Nothing holds the screw');
        }
      }
    }
    if (P.family === 'self_drilling_screw' && typeof P.grip === 'number') {
      const cap = partRow('self_drilling_screw', P.size)?.drill_capacity;
      if (cap && P.grip > cap + 1e-4) add('drillCapacity', 'error', [screw.id], `${P.name}: ${fmt(P.grip)} of material; a ${P.size} point drills ${fmt(cap)} of steel — drill a pilot hole or use a bigger point`, at);
    }
    if (P.family === 'blind_rivet' && typeof P.grip === 'number') {
      try {
        const g = partGeom(normalizeSpec({ family: 'blind_rivet', size: P.size, length: P.length }));
        if (g.grip && (P.grip < g.grip[0] - 1e-3 || P.grip > g.grip[1] + 1e-3)) add('rivetGrip', 'error', [screw.id], `${P.name}: the material is ${fmt(P.grip)}; this rivet grips ${fmt(g.grip[0])} to ${fmt(g.grip[1])}`, at);
      } catch { /* not a table rivet */ }
    }
  }

  // ---------------------------------------------------------------- bolted plates (AISC)
  const bolts = parts.filter((p) => THREADED.has(p.part.family) && p.part.role === 'part' && p.axis);
  for (const { b, F } of plates) {
    const fr = b.flat.frame;
    if (!fr) continue;
    const holes = [];
    for (const bolt of bolts) {
      const den = bolt.axis.z[0] * fr.n[0] + bolt.axis.z[1] * fr.n[1] + bolt.axis.z[2] * fr.n[2];
      if (Math.abs(den) < 0.9) continue;
      const s = ((fr.o[0] - bolt.axis.o[0]) * fr.n[0] + (fr.o[1] - bolt.axis.o[1]) * fr.n[1] + (fr.o[2] - bolt.axis.o[2]) * fr.n[2]) / den;
      const P3 = [0, 1, 2].map((i) => bolt.axis.o[i] + bolt.axis.z[i] * s - fr.o[i]);
      const p = [P3[0] * fr.x[0] + P3[1] * fr.x[1] + P3[2] * fr.x[2], P3[0] * fr.y[0] + P3[1] * fr.y[1] + P3[2] * fr.y[2]];
      const H = F.holes.find((x) => x.circle && Math.hypot(x.circle.c[0] - p[0], x.circle.c[1] - p[1]) < x.circle.r);
      const d = threadOf(bolt.part.size)?.d;
      if (H && d && !holes.some((x) => x.H === H)) holes.push({ H, d, bolt });
    }
    for (const x of holes) {
      const need = boltEdgeMin(x.d);
      if (!need) continue;
      const e = F.holeEdge(x.H.i).d + x.H.circle.r;
      if (e < need - 1e-6) add('boltEdge', 'error', [b.id, x.bolt.id], `Bolt hole centre is ${fmt(e)} from the edge; a ${inchText(x.d)} bolt needs ${fmt(need)}`, x.H.at3 || flatTo3(b.flat, x.H.c), `h${x.H.i}`);
    }
    for (let i = 0; i < holes.length; i++) {
      for (let j = i + 1; j < holes.length; j++) {
        const A = holes[i], B = holes[j];
        const d = Math.max(A.d, B.d);
        if (d < 0.5 - 1e-6) continue;
        const s = Math.hypot(A.H.circle.c[0] - B.H.circle.c[0], A.H.circle.c[1] - B.H.circle.c[1]);
        const lim = boltSpacingMin(d);
        if (s < lim.error - 1e-6) add('boltSpacing', 'error', [b.id, A.bolt.id, B.bolt.id], `Bolts are ${fmt(s)} apart centre to centre; ${inchText(d)} bolts need ${fmt(lim.error)}`, A.H.at3, `s${A.H.i}-${B.H.i}`);
        else if (s < lim.warn - 1e-6) add('boltSpacing', 'warn', [b.id, A.bolt.id, B.bolt.id], `Bolts are ${fmt(s)} apart centre to centre; ${fmt(lim.warn)} (3 x d) is preferred`, A.H.at3, `s${A.H.i}-${B.H.i}`);
      }
    }
  }

  // ---------------------------------------------------------------- frames
  const members = (cutList || []).filter((r) => r.kind === 'member');
  counts.frame = members.length;
  if (stick > 0) {
    const fl = fmtLen || fmt;
    for (const r of members) {
      if (r.length > stick + 1e-6) add('frameStock', 'error', [r.bodyId], `${r.label} is ${fl(r.length)} long; the stock is ${fl(stick)}`, null);
    }
  }

  // ---------------------------------------------------------------- interference
  for (const x of hits || []) {
    add('interference', 'error', [x.a, x.b], `${nameOf(x.a)} and ${nameOf(x.b)} overlap (${x.volume < 0.001 ? x.volume.toExponential(1) : x.volume.toFixed(3)} cu in)`, x.at);
  }

  issues.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
  const n = (s) => issues.filter((i) => i.sev === s).length;
  return {
    issues,
    summary: {
      errors: n('error'), warnings: n('warn'), infos: n('info'),
      parts: counts.sheet + counts.plate + counts.part + counts.frame, checked: counts,
      process: proc,
      machines: { table: tables.length > 0, cutters: inUse.map((c) => c.process), brake: !!machines?.brake, dies: !!machines?.brake?.dies?.length, tons: !!machines?.brake?.tons, shear: !!machines?.shear },
      dieEstimated: estimated,
      interference: hits !== null,
    },
  };
}

export { estimateDie };
