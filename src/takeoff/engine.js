// Takeoff build (pure, Node-tested): what the TAKEOFF workspace plays and lists.
//
//   The stand-in engine replays a takeoff in its reading order, one item a beat (SEC_PER_ITEM at 1x, on the SHOP
//   workspace's Player: play, pause, step, scrub). What has been read is always the first `count` items of the
//   order: the real engine adds what it reads on the end of the order (mergeJob) and it is built as it lands.
//
//   TakeoffModel   the shop-real model of the built items, one item at a time (cached: an item's pieces do not
//                  depend on what else is built), joined for the checks and the list
//   itemInfo       a list row: title, the line under it, the system
//   itemStatus     each item's worst problem
//   materialList   the takeoff list's totals: duct by size, fittings, flex, devices, boxes, units
//   takeoffCsv     the list and the totals as CSV (Excel opens it)
import { allItems, findItem, itemKey, runLength, sizeText, sizeArea, SYSTEMS, runSystemLabel, pieceWall, WALLS, unitSystem, pieceLiner, linerText } from './job.js';
import { modelPieceFab, lineFab } from './fab.js';
import { materialLabel } from '../duct/catalog.js';
import { buildModel } from './geometry.js';
import { SCOPE_FIELDS, SCOPE_KEYS, scopeOf } from './scopes.js';
import { ftIn } from './checks.js';
import { accessoryLabel, fittingLabelOf } from '../duct/jdfittings.js';
import { RISING, risingSize } from './accessories.js';
import { hangerParts, hangerRows, flexSupports, hangerRules, rodText, hangerLabel } from './hangers.js';
import { getHangerTables } from './hangertables.js';

/** Seconds per item at 1x, and the speeds the bar offers. */
export const SEC_PER_ITEM = 1;
export const SPEEDS = [1, 4, 16];

/** The item keys of a job in reading order (what the replay plays). */
export function orderKeys(job) {
  return allItems(job).map((e) => itemKey(e.kind, e.id));
}

/** The replay for the Player: an item lands at each whole beat. */
export function replayTimes(n, sec = SEC_PER_ITEM) {
  return { duration: n * sec, marks: Array.from({ length: n }, (_, i) => ({ t: (i + 1) * sec, i })) };
}
/** How many items are read at time t. */
export function countAt(t, n, sec = SEC_PER_ITEM) {
  if (!(t > 0)) return 0;
  return Math.max(0, Math.min(n, Math.floor(t / sec + 1e-9)));
}

/** Join item models into one (box -> piece numbers follow the joined pieces). */
export function joinModels(list) {
  const out = { pieces: [], parts: [], ends: [], boxes: [] };
  for (const m of list) {
    const base = out.pieces.length;
    out.pieces.push(...m.pieces);
    out.parts.push(...m.parts);
    out.ends.push(...m.ends);
    for (const b of m.boxes) out.boxes.push(b.piece >= 0 ? { ...b, piece: b.piece + base } : b);
  }
  return out;
}

/**
 * What an item's model is built from (its own record and what it hangs on): two jobs with the same signature for an
 * item build it the same, so an edit rebuilds only the items it touched.
 */
export function itemSig(job, key) {
  const i = key.indexOf(':');
  const kind = key.slice(0, i), id = key.slice(i + 1);
  const it = findItem(job, kind, id);
  const run = (rid) => job.runs.find((r) => r.id === rid) || null;
  // (round 8: the job's spec too - its liner and clear inside sizes make lined duct's sheet metal)
  const common = [job.heights, job.jointIn, job.jointFromTakeoff, job.spec || null];
  if (!it) return '';
  // (a tee's ducts shape it too: their sizes where they reach it, and where they run)
  // (and a flex straight on its round end: that end has no cap)
  if (kind === 'run') return JSON.stringify([it, [it.start, it.end].map((e) => (e.on ? run(e.on) : null)), [it.start, it.end].map((e) => (e.k === 'tee' ? (e.with || []).map((w) => { const o = run(w); return o ? [o.id, o.segs[0].size, o.segs[o.segs.length - 1].size, o.start, o.end, o.segs[0].wall, o.segs[0].liner, o.segs[o.segs.length - 1].wall, o.segs[o.segs.length - 1].liner] : null; }) : null)), (job.terminals || []).filter((t) => t.feed?.run === it.id && t.feed.atEnd).map((t) => [t.tag, t.feed.atEnd, !!t.feed.flex, !!t.feed.noFlex]), common]);
  if (kind === 'vav') {
    const ends = job.runs.filter((r) => (r.end.k === 'vav_in' || r.start.k === 'vav_out'));
    return JSON.stringify([it, ends, common]);
  }
  if (kind === 'terminal') {
    const cs = job.collars.filter((c) => c.grille === it.tag);
    const drops = job.runs.filter((r) => (r.start.k === 'drop' && r.start.grille === it.tag) || (r.end.k === 'drop' && r.end.grille === it.tag)).map((r) => r.id);
    return JSON.stringify([it, it.feed ? run(it.feed.run) : null, cs, cs.map((c) => run(c.run)), drops, job.types[it.type] || null, common]);
  }
  // a unit: where the risers to it stand, and the ducts on it - a fan coil stands at their height (round 7: a fan coil kept
  // the height it had before its return went onto it, under its ducts)
  const on = job.runs.filter((r) => (r.start.k === 'unit' && r.start.tag === id) || (r.end.k === 'unit' && r.end.tag === id)).map((r) => [r.id, r.start, r.end, r.segs[0]?.z ?? null, r.segs[r.segs.length - 1]?.z ?? null]);
  return JSON.stringify([it, job.runs.filter((r) => r.start.k === 'riser' || r.end.k === 'riser').map((r) => [r.id, r.pts, r.sys]), on, common]);
}

/** The model of a takeoff, built item by item and cached (a new job or new standards: a new TakeoffModel). */
export class TakeoffModel {
  constructor(job, standards = {}) {
    this.job = job;
    this.standards = standards;
    this.cache = new Map();
  }
  /** One item's pieces and parts. */
  item(key) {
    let m = this.cache.get(key);
    if (!m) {
      m = buildModel(this.job, { built: new Set([key]), standards: this.standards });
      this.cache.set(key, m);
    }
    return m;
  }
  /** Forget an item (the engine read it again). */
  forget(key) { this.cache.delete(key); }
  /** The joined model of these items. */
  model(keys) { return joinModels(keys.map((k) => this.item(k))); }
}

const KIND_WORD = { equipment: 'Unit', run: 'Duct run', vav: 'VAV box', terminal: 'Air device' };
const UNIT_WORD = { RTU: 'rooftop unit', AHU: 'air handler', ACU: 'air conditioning unit', ACCU: 'condensing unit', CU: 'condensing unit', MAU: 'makeup air unit', DOAS: 'outside air unit', EF: 'exhaust fan', SF: 'supply fan', RF: 'return fan', FCU: 'fan coil', UV: 'unit ventilator', ERV: 'energy recovery unit', UH: 'unit heater', CUH: 'cabinet unit heater', GRV: 'relief ventilator', UNIT: 'unit' };
const cfm = (v) => (v ? `${Math.round(v).toLocaleString('en-US')} cfm` : '');
const join = (...parts) => parts.filter(Boolean).join(' · ');

/** The sizes along a run: "31×22 FO → 22×18 FO", or one size. */
export function runSizes(r) {
  const list = [];
  for (const s of r.segs) { const t = sizeText(s.size); if (list[list.length - 1] !== t) list.push(t); }
  return list.length > 1 ? `${list[0]} → ${list[list.length - 1]}` : list[0] || '';
}

/** A list row for an item: { title, sub, sys, kind, word }. fmt.long writes a run's length (default ft-in). */
export function itemInfo(job, key, { fmt = null } = {}) {
  const len = fmt?.long || ftIn;
  const i = key.indexOf(':');
  const kind = key.slice(0, i), id = key.slice(i + 1);
  const it = findItem(job, kind, id);
  const row = { key, kind, id, title: id, sub: '', sys: null, word: KIND_WORD[kind] || kind };
  // (0.91.0) a hanger: its number and its duct line
  if (kind === 'hanger') {
    const hg = job.hangers?.items?.find((x) => x.id === id);
    return { ...row, title: hg ? hangerLabel(job, id) : id, word: 'Hanger', sub: hg ? `on ${hg.run}, ${(fmt?.long || ftIn)(hg.s)} along it${hg.hand ? ', placed by hand' : ''}` : '', sys: hg ? job.runs.find((r) => r.id === hg.run)?.sys || null : null };
  }
  if (!it) return row;
  if (kind === 'equipment') {
    row.sub = join(cfm(it.cfm), UNIT_WORD[(it.type || '').toUpperCase()] || (it.type || '').toLowerCase());
    // (round 7: an exhaust fan's list row said Supply, a condensing unit's too)
    row.sys = unitSystem(it.type || it.tag);
  } else if (kind === 'run') {
    row.sys = it.sys;
    // (its System as PROPERTIES and the takeoff list say it: the shop's own name when it has one - round 8)
    row.sub = join(runSystemLabel(it), runSizes(it), len(runLength(it, job)));
  } else if (kind === 'vav') {
    row.sys = 'SA';
    // (round 7: a dual duct terminal - its two inlets)
    if (it.dual) row.word = 'dual duct terminal';
    row.sub = join(cfm(it.cfm), it.dual ? `${it.inlet ? `${it.inlet}"` : '?'} cold / ${(it.inletHot || it.inlet) ? `${it.inletHot || it.inlet}"` : '?'} hot deck` : it.inlet ? `${it.inlet}" inlet` : '');
  } else if (kind === 'terminal') {
    row.sys = it.sys;
    const what = it.kind === 'grille' ? `${SYSTEMS[it.sys]?.word || ''} grille`.trim() : 'diffuser';
    row.sub = join(it.type ? `Type ${it.type} ${what}` : what[0].toUpperCase() + what.slice(1), cfm(it.cfm), it.neck ? sizeText(it.neck) : '');
  }
  return row;
}

/** The worst problem on each item: Map(key -> 'error' | 'warn' | 'info'). */
export function itemStatus(problems) {
  const rank = { error: 3, warn: 2, info: 1 };
  const out = new Map();
  for (const p of problems) for (const k of p.items || []) if (!out.has(k) || rank[p.sev] > rank[out.get(k)]) out.set(k, p.sev);
  return out;
}

const deg = (rad) => Math.round((rad * 180) / Math.PI / 5) * 5;
const GROUP_ORDER = ['Duct', 'Fittings', 'Accessories', 'Flex and runouts', 'Air devices', 'VAV boxes', 'Units', 'Hangers'];
const ITEM_ORDER = ['Straight duct', 'Riser', 'Drop', 'Joint', 'Radius elbow', 'Mitered elbow', 'Transition', 'Offset', 'Tap collar', 'End cap', 'Spin-in', 'Volume damper', 'Flex', 'Diffuser', 'Supply grille', 'Return grille', 'Exhaust grille', 'Transfer grille', 'Louver', 'Roof vent', 'Bird screen', 'Rain cap'];

/**
 * The takeoff list's totals from a built model: [{ group, item, size, qty, unit }]. Duct and flex in feet, the rest
 * counted. Groups in the order a shop prices them: duct, fittings, accessories, flex and runouts, air devices, boxes,
 * units, and (0.91.0) the hangers once they are laid out (hangers: hangers.js hangerParts of the built lines).
 */
export function materialList(job, model, { fmt = null, standards = {}, hangers = null } = {}) {
  const short = fmt?.short || ((v) => `${Math.round(v)}"`);
  const rows = new Map();
  const add = (group, item, size, qty, unit) => {
    const k = `${group}|${item}|${size}`;
    const r = rows.get(k);
    if (r) r.qty += qty; else rows.set(k, { group, item, size, qty, unit });
  };
  // (what a piece is made of when it is not plain galvanized single wall - round 7, "SA-AL-DW": aluminum, double wall -
  // its own rows: a shop prices them apart)
  // (round 8: a lined piece's liner, and the clear inside size its sheet metal was made bigger from - the list's size
  // is the sheet metal's)
  const made = (p) => {
    const m = modelPieceFab(job, p)?.material;
    const w = pieceWall(job, p);
    const L = w === 'lined' ? pieceLiner(job, p, standards) : null;
    const clear = L?.grown && p.size && p.kind !== 'transition' ? `, ${sizeText({ ...p.size, w: p.size.w - 2 * L.t, d: p.size.d - 2 * L.t })} clear inside` : '';
    const wallWord = w === 'lined' ? `lined ${linerText(L?.t ?? 1)}${clear}` : w ? WALLS[w].label.toLowerCase() : null;
    const words = [m && m !== 'galvanized' ? materialLabel(m).toLowerCase() : null, wallWord].filter(Boolean);
    return words.length ? ` (${words.join(', ')})` : '';
  };
  // (round 8: a line left out of the takeoff - not this shop's work - is not counted)
  const leftOut = new Set(job.runs.filter((r) => r.leftOut).map((r) => r.id));
  for (const p of model.pieces) {
    if (p.run && leftOut.has(p.run)) continue;
    const size = p.size ? sizeText(p.size) : '';
    if (p.kind === 'straight') {
      // (a rising branch's riser: its first inches are the fitting's own branch, counted with it)
      const len = (Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) - (p.stub || 0)) / 12;
      if (len > 0.01) add('Duct', `${p.tapLeg ? `Tap leg, ${p.tapAngle != null ? `${p.tapAngle}° round the main` : `${p.tapFace} of main`}` : p.riser ? 'Riser' : p.drop ? 'Drop' : 'Straight duct'}${made(p)}`, size, len, 'ft');
    } else if (p.kind === 'joint') add('Duct', 'Joint', size, 1, 'ea');
    else if (p.kind === 'elbow') add('Fittings', `${p.mitered ? 'Mitered' : 'Radius'} elbow ${deg(p.angle ?? p.theta ?? Math.PI / 2)}°${made(p)}`, size, 1, 'ea');
    else if (p.kind === 'transition') {
      const a = sizeText(p.sizeA), b = sizeText(p.sizeB);
      // (round 8, L12) a jog made one piece: the offset transition, how far over (and up or down) in its size
      const over = p.jog ? `, ${short(Math.abs(p.jog.off))} over${Math.abs(p.b[2] - p.a[2]) > 0.25 ? `, ${short(Math.abs(p.b[2] - p.a[2]))} ${p.b[2] > p.a[2] ? 'up' : 'down'}` : ''}` : '';
      if (p.jog && a === b) add('Fittings', `Offset in plan${made(p)}`, `${a}${over}`, 1, 'ea');
      else if (p.jog) add('Fittings', `Offset transition${made(p)}`, `${a} → ${b}${over}`, 1, 'ea');
      else if (a === b) add('Fittings', `Offset${made(p)}`, `${a}, ${short(Math.abs(p.b[2] - p.a[2]))}`, 1, 'ea');
      // (one fitting whichever way its line runs: the bigger end first - round 7, a fan coil's 27×6 → 25×10 and
      // 25×10 → 27×6 were two rows)
      else {
        const big = sizeArea(p.sizeA) > sizeArea(p.sizeB) || (sizeArea(p.sizeA) === sizeArea(p.sizeB) && a > b);
        add('Fittings', `Transition${made(p)}`, big ? `${a} → ${b}` : `${b} → ${a}`, 1, 'ea');
      }
    // (an end made as a boot, a box, a hood, a screen ... is listed as that - round 7: every one said "End cap")
    } else if (p.kind === 'cap') add('Fittings', `${p.fit && !/^(end_cap|round_cap|oval_cap)$/.test(p.fit) ? fittingLabelOf(p.fit) : 'End cap'}${made(p)}`, size, 1, 'ea');
    else if (p.kind === 'tee') add('Fittings', `${p.ports > 3 ? 'Cross' : 'Tee'}${made(p)}`, size, 1, 'ea');
    // (round 7: a new branch's tap on an existing main - made with the new work, set on the existing duct)
    else if (p.kind === 'collar' && p.existingTap) add('Fittings', 'Tap on existing duct', size, 1, 'ea');
    else if (p.kind === 'collar') add(p.spinIn ? 'Flex and runouts' : 'Fittings', p.spinIn ? 'Spin-in' : p.tapFace ? `Tap collar, ${p.tapAngle != null ? `${p.tapAngle}° round the main` : `${p.tapFace} of main`}${p.shoe ? ' (shoe)' : ''}` : 'Tap collar', size, 1, 'ea');
    // (round 7: dampers, access doors, attenuators in the straights - counted; one with its mark from the drawing, such
    // as MD-4, on a row of its own: the shop orders a motorized damper by its mark)
    // (a runout's own damper - made with it, auto - is the flex's Volume damper below: not counted twice)
    // (round 7) a flex connector where a duct meets a fan or an air handler (the shop's standard, or the end's own say)
    else if (p.kind === 'accessory' && p.fc) add('Accessories', 'Flex connector', size, 1, 'ea');
    // (round 7) a round drop off a duct's bottom (a hood's, a furnace's): its collar in the duct, and the duct it is in -
    // straight duct
    else if (p.kind === 'accessory' && RISING.has(p.type) && risingSize(job.runs.find((r) => r.id === p.run)?.acc?.[p.acc]).shape === 'round') {
      add('Fittings', 'Tap collar', sizeText(risingSize(job.runs.find((r) => r.id === p.run).acc[p.acc])), 1, 'ea');
      const len = p.a && p.b ? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) / 12 : 0;
      if (len > 0.01) add('Duct', `Straight duct${made(p)}`, size, len, 'ft');
    }
    else if (p.kind === 'accessory' && !p.auto) {
      const mk = job.runs.find((r) => r.id === p.run)?.acc?.[p.acc]?.mark;
      // (only a mark that names one, such as MD-4: the drawing's bare FD or VD says only what it is - round 7, "Fire
      // damper FD" and "Fire damper" were two rows of the same dampers)
      const named = mk && /\d/.test(mk) ? mk : null;
      add('Accessories', `${accessoryLabel(p.type || '') || 'Accessory'}${named ? ` ${named}` : ''}`, size, 1, 'ea');
      // (round 7) a volume damper in its joint of straight: the joint is still duct, made with the damper in it - its
      // length is straight duct too (a runout's damper had taken its straight out of the list: 28 ft of 6Ø on one floor)
      if (p.inJoint && p.a && p.b) {
        const len = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) / 12;
        if (len > 0.01) add('Duct', `Straight duct${made(p)}`, size, len, 'ft');
      }
    }
  }
  for (const pt of model.parts) {
    if (pt.kind === 'flex') {
      add('Flex and runouts', 'Flex', `${pt.dia}Ø`, pt.length / 12, 'ft');
      if (pt.vd) add('Flex and runouts', 'Volume damper', `${pt.dia}Ø`, 1, 'ea');
    } else if (pt.kind === 'diffuser' || pt.kind === 'grille') {
      const t = findItem(job, 'terminal', pt.tag);
      const type = t?.type ? job.types[t.type] : null;
      const word = pt.kind === 'grille' ? `${SYSTEMS[pt.sys]?.label || ''} grille`.trim() : 'Diffuser';
      add('Air devices', `${word}${t?.type ? ` type ${t.type}` : ''}`, [pt.face && sizeText(pt.face), pt.face?.shape === 'round' && pt.neck ? `${sizeText(pt.neck)} neck` : null, type?.model].filter(Boolean).join(' '), 1, 'ea');
      // (round 7) a register or grille on its duct: the collar into the duct, its neck's size, made with the duct (the
      // shop's bottom collar under a return main, a sidewall grille's collar off a corridor main)
      if ((pt.kind === 'grille' || pt.kind === 'diffuser') && pt.collar && pt.neck) add('Fittings', 'Tap collar', sizeText(pt.neck), 1, 'ea');
      // (round 7) a grille in a wall with a fire damper behind it: the damper, its neck's size
      if (pt.kind === 'grille' && pt.wall && pt.fd) add('Accessories', 'Fire damper', sizeText(pt.neck || pt.face), 1, 'ea');
    } else if (pt.kind === 'vav') add('VAV boxes', pt.dual ? 'Dual duct terminal' : 'VAV box', pt.dual ? `${pt.dia}" / ${pt.hotDia}" inlets` : `${pt.dia}" inlet`, 1, 'ea');
    // (an air handler up over its risers is an air handler - round 7: one was listed a rooftop unit)
    else if (pt.kind === 'rtu') { const w = UNIT_WORD[pt.type] || UNIT_WORD.RTU; add('Units', w[0].toUpperCase() + w.slice(1), pt.tag, 1, 'ea'); }
    else if (pt.kind === 'unit') { const w = UNIT_WORD[pt.type] || 'unit'; add('Units', w[0].toUpperCase() + w.slice(1), pt.tag, 1, 'ea'); }
    // (round 7: an intake's wall louver at a duct's end - bought, by others: counted for the connection to it)
    else if (pt.kind === 'louver') add('Air devices', 'Louver (by others)', sizeText(pt.faceSize), 1, 'ea');
    // (round 7: a riser's top over the roof - its bird screen and rain cap made or bought with the duct; its roof vent
    // bought, by others)
    else if (pt.kind === 'screen') add('Accessories', 'Bird screen', sizeText(pt.size), 1, 'ea');
    else if (pt.kind === 'raincap') add('Accessories', 'Rain cap', sizeText(pt.size), 1, 'ea');
    else if (pt.kind === 'roofvent') add('Air devices', 'Roof vent (by others)', sizeText(pt.size), 1, 'ea');
  }
  const list = [...rows.values()];
  for (const r of list) if (r.unit === 'ft') r.qty = Math.round(r.qty * 10) / 10;
  // (0.91.0) the hangers: trapezes, bands, straps, rod, what holds each rod up, and flex supports every 4 ft
  if (hangers?.length) list.push(...hangerRows(hangers, flexSupports(model, standards), { upper: hangerRules(standards, job).upper }));
  const area = (s) => { const m = /^(\d+(?:\.\d+)?)(?:[x×](\d+(?:\.\d+)?))?/.exec(s); return m ? +m[1] * (m[2] ? +m[2] : +m[1]) : 0; };
  const rank = (r) => { const i = ITEM_ORDER.findIndex((w) => r.item.startsWith(w)); return i < 0 ? ITEM_ORDER.length : i; };
  // (the hangers keep hangerRows' own order)
  const hung = list.filter((r) => r.group === 'Hangers');
  return [...list.filter((r) => r.group !== 'Hangers').sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || rank(a) - rank(b) || a.item.localeCompare(b.item) || area(b.size) - area(a.size) || a.size.localeCompare(b.size)), ...hung];
}

/** (0.91.0) The hangers of the built duct lines (hangers.js), or null when none are laid out. */
export function builtHangers(job, model, built, standards = {}) {
  const items = job?.hangers?.items;
  if (!items?.length || !getHangerTables()) return null; // (no hanger tables entered: no hanger is sized, none is counted)
  const runs = new Set((built ? [...built] : job.runs.map((r) => itemKey('run', r.id))).filter((k) => k.startsWith('run:')).map((k) => k.slice(4)));
  return hangerParts(job, model, items.filter((h) => runs.has(h.run)), standards);
}

/** CSV text: one cell per field, quoted when it has to be. */
function csvRow(cells) {
  return cells.map((c) => {
    const t = c == null ? '' : String(c);
    return /[",\n\r]/.test(t) || /^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  }).join(',');
}

/**
 * The takeoff list as CSV: the items read (in reading order, with their problems), then the totals. built: the item
 * keys to list (in order); problems: the checks' list (optional); fmt { long, short }: lengths (default ft-in).
 * The caller adds the UTF-8 byte order mark when it writes a file (Excel then reads Ø, × and ° right).
 */
export function takeoffCsv(job, model, built, problems = [], { fmt = null, standards = {} } = {}) {
  const len = fmt?.long || ftIn;
  const status = itemStatus(problems);
  const lines = [];
  lines.push(csvRow([`Takeoff: ${job.name}${job.number ? ` (${job.number})` : ''}`]));
  if (job.sheet?.name) lines.push(csvRow([`Sheet: ${job.sheet.name}${job.sheet.scale ? `, ${job.sheet.scale}` : ''}`]));
  lines.push('');
  // the scope tags after the item's own columns (src/takeoff/scopes.js); the system is one column, "System": a duct
  // line's own (job.js runSystemLabel), else the item's air system, else its scope system
  const tagKeys = SCOPE_KEYS.filter((k) => k !== 'system');
  const scopeHead = SCOPE_FIELDS.filter(([k]) => k !== 'system').map(([, w]) => w);
  lines.push(csvRow(['Item', 'What', 'System', 'Size', 'Length', 'CFM', 'Problems', ...scopeHead, 'Material', 'Wall']));
  const outIds = [];
  for (const key of built) {
    const info = itemInfo(job, key, { fmt });
    const it = findItem(job, info.kind, info.id);
    if (!it) continue;
    // (round 8: a line left out of the takeoff is said under the list, not counted in it)
    if (info.kind === 'run' && it.leftOut) { outIds.push(`${it.id}${it.scope?.system ? ` (${it.scope.system})` : ''}`); continue; }
    let size = '', length = '', flow = it.cfm ?? '';
    if (info.kind === 'run') { size = runSizes(it); length = len(runLength(it, job)); flow = ''; }
    else if (info.kind === 'vav') size = it.dual ? `${it.inlet || '?'}" / ${it.inletHot || it.inlet || '?'}" inlets` : it.inlet ? `${it.inlet}" inlet` : '';
    else if (info.kind === 'terminal') size = it.neck ? sizeText(it.neck) : '';
    const n = problems.filter((p) => p.sev !== 'info' && (p.items || []).includes(key)).length;
    let what = info.kind === 'terminal' ? info.sub.split(' · ')[0] : info.kind === 'equipment' ? (info.sub.split(' · ').pop() || info.word) : info.word;
    what = what ? what[0].toUpperCase() + what.slice(1) : '';
    const sc = scopeOf(job, it);
    const sys = info.kind === 'run' ? runSystemLabel(it) : SYSTEMS[info.sys]?.label || sc.system;
    const safe = (v) => (/^[=+\-@]/.test(v || '') ? `'${v}` : v); // a typed tag Excel would run as a formula stays text
    // (a duct line's material - its FABRICATION's, else AlmostCAM's standard: blank - and its wall: one, or each piece's)
    let mat = '', wall = '';
    if (info.kind === 'run') {
      const m = lineFab(job, it.id)?.material;
      mat = m ? materialLabel(m) : '';
      const ws = [...new Set(it.segs.map((s) => (WALLS[s.wall] ? WALLS[s.wall].label : 'Single wall')))];
      wall = ws.length === 1 ? (ws[0] === 'Single wall' ? '' : ws[0]) : it.segs.map((s) => (WALLS[s.wall] ? WALLS[s.wall].short : 'SW')).join(' / ');
    }
    lines.push(csvRow([info.title, what, safe(sys), size, length, flow, n ? `${n} (${status.get(key) === 'error' ? 'error' : 'warning'})` : '', ...tagKeys.map((k) => safe(sc[k])), mat, wall]));
  }
  if (outIds.length) lines.push(csvRow([`Left out of the takeoff: ${outIds.join(', ')}`]));
  lines.push('');
  lines.push(csvRow(['Group', 'Item', 'Size', 'Qty', 'Unit']));
  const hangers = builtHangers(job, model, built, standards);
  for (const r of materialList(job, model, { fmt, standards, hangers })) lines.push(csvRow([r.group, r.item, r.size, r.unit === 'ft' ? r.qty.toFixed(1) : r.qty, r.unit]));
  // (0.91.0) every hanger: where it is along its line, what it is and its rods' lengths - the crew's list
  if (hangers?.length) {
    lines.push('');
    lines.push(csvRow(['Hanger', 'Line', 'Along the line', 'Duct', 'Hanger', 'Rod', 'Rod lengths', 'Trapeze or strap', 'Load (lb)', 'Note']));
    for (const h of hangers) {
      const what = h.type === 'trapeze' ? 'Trapeze' : h.type === 'band' ? 'Band' : h.type === 'strap' ? 'Straps' : '';
      const rod = h.rods?.length ? rodText(Math.max(...h.rods.map((r) => r.dia))) : '';
      const member = h.type === 'trapeze' ? `${h.member?.name || 'size it'} × ${len(h.member?.cut || 0)}` : h.type === 'strap' && h.strap ? `${h.strap.count} × ${len(h.strap.len)}` : '';
      lines.push(csvRow([h.label, h.run, len(h.s), h.size ? sizeText(h.size) : '', what, rod, (h.rods || []).map((r) => len(r.len)).join(' / '), member, h.load ?? '', h.special || '']));
    }
  }
  return lines.join('\r\n') + '\r\n';
}
