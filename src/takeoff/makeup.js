// Make-up air balance (0.104.0, TAKEOFF > CHECK > AIR > Make-Up Air...): the person groups rooms into zones; for each zone the
// air taken out (exhaust: air devices on exhaust duct in its rooms, and exhaust fans that serve it) is set against the air
// put back (make-up: air devices in its rooms fed from a make-up unit, and a make-up unit that serves it), and what it takes
// to heat that make-up air. Pure (Node-tested). Written here; no code taken from MutinyBIM. Its balance/makeup-air.ts
// (Apache-2.0) is the heat of make-up air, Q = 1.08 x cfm x dT (the sensible heat equation of standard air, 60 x 0.075 x
// 0.24, a public formula) - the approach the heat here follows, computed from the job's own air density; the zones, the
// exhaust and make-up lists and the balance are the takeoff's own and are not in MutinyBIM.
//
//   zonesOf(list)            -> [{ id, name, rooms: [number], makeupPct? }]   the design's `zones` read (blank / bad rows dropped)
//   zonesJson(zones)         -> the design's `zones`
//   heatingBtuh(cfm, dT, rho) -> Btu/h to warm `cfm` of air (density rho kg/m3) dT degrees F: 60 x rho x cp x cfm x dT
//   makeupAir(job, { standards, pressure }) -> { zones: [Row], notes: [text], air, heat: { dT, ok } }
//     Row = { id, name, rooms, pct, exhaust: { cfm, items }, makeup: { cfm, items }, target (pct of exhaust), net (make-up less
//             exhaust), diff (make-up less target), status: 'ok' | 'short' | 'over' | 'none' | 'empty', btuh | null }
//     item = { label, cfm, kind: 'device' | 'fan' | 'unit', tag, at? }
//   makeupProblems(job, res, { standards }) -> problems in the checks' shape (kind 'makeup')
//
// Not guessed: no zone is made for the person, a room in no zone is not counted, and a device whose room is not known is
// listed but in no zone. Numbers: cp = 0.24 Btu/(lb F) and the pounds per cubic foot of a kilogram per cubic meter are
// physics constants below with their source (cp: verify); the band the make-up may differ from its target by is the shop's,
// Standards makeupAir.toleranceCfm (Preferences > Takeoff Standards); the design temperatures are the job's
// (job.air.winterOutdoorF, indoorF), typed in the window - none is shipped.
import { roomOf, itemKey } from './job.js';
import { jobAir, LB_FT3_PER_KG_M3 } from './air.js';
import { pressureDrop } from './pressure.js';

/** Specific heat of dry air, Btu/(lb F): ASHRAE Handbook - Fundamentals (psychrometrics), the usual 0.24; not checked here (verify). */
export const CP_AIR = 0.24;
/** Pounds per cubic foot of one kilogram per cubic meter: 0.45359237 kg/lb (exact) over 0.028316846592 m3/ft3 (exact). */
export { LB_FT3_PER_KG_M3 };
export const MAKEUP_SOURCES = Object.freeze({
  heat: 'Q = 60 x rho x cp x cfm x dT (Btu/h): rho lb/ft3, cp 0.24 Btu/(lb F), cfm, dT in F; 60 min/h. At standard air (0.075 lb/ft3) it is 1.08 x cfm x dT. cp and the standard density are from ASHRAE Handbook - Fundamentals, not checked here',
  verify: true,
});
/** A balanced zone: the make-up equals its exhaust. */
export const BALANCED_PCT = 100;
/** The kinds of unit that put outside air back into a space (by the unit's type or its tag's start). */
export const MAKEUP_UNIT = /^(MAU|MUA|DOAS|DOAU|OAU)\b/i;
const EXHAUST_FAN = /^(?:[A-Z]{0,4}EF|EXH)[-\s]?\d|exhaust|relief|hood/i;

const num = (v) => { const x = typeof v === 'string' ? Number(v.replace(/,/g, '')) : v; return Number.isFinite(x) ? x : null; };
const roomKey = (v) => String(v ?? '').trim().toUpperCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The design's zones. Rooms may be a list or text "101, 102"; a zone needs a name or an id and at least one room. */
export function zonesOf(list) {
  if (!Array.isArray(list)) return [];
  const out = [], seen = new Set();
  for (const z of list) {
    if (!z || typeof z !== 'object') continue;
    const rooms = (Array.isArray(z.rooms) ? z.rooms : String(z.rooms ?? '').split(/[;,]/)).map(roomKey).filter(Boolean);
    const name = String(z.name ?? '').trim().slice(0, 60);
    let id = String(z.id ?? '').trim().slice(0, 30) || name;
    if (!id || !rooms.length || seen.has(id)) continue;
    seen.add(id);
    const pct = num(z.makeup_pct ?? z.makeupPct);
    out.push({ id, name: name || id, rooms: [...new Set(rooms)], ...(pct != null && pct >= 0 && pct <= 1000 ? { makeupPct: pct } : {}) });
  }
  return out;
}
export const zonesJson = (zones) => zones.map((z) => ({ id: z.id, name: z.name, rooms: z.rooms.slice(), ...(Number.isFinite(z.makeupPct) ? { makeup_pct: z.makeupPct } : {}) }));

/** Btu/h to warm cfm of air (density rho kg/m3, standard air when blank) by dT degrees F. */
export function heatingBtuh(cfm, dT, rhoKgM3 = 1.204) {
  return 60 * rhoKgM3 * LB_FT3_PER_KG_M3 * CP_AIR * cfm * dT;
}

/** Whether a unit's or fan's "serves" text names a room (as a whole number, not part of a longer one) of a zone, or the zone's name. */
function names(text, zone) {
  const t = String(text || '');
  if (!t.trim()) return false;
  const room = (n) => new RegExp(`(?<![\\w.])${esc(n)}(?![\\w.])`, 'i').test(t);
  return zone.rooms.some(room) || (zone.name.length >= 3 && t.toLowerCase().includes(zone.name.toLowerCase()));
}

/** The roomed devices of the takeoff: { terminal, room }. */
const roomOfTerminal = (job, t) => roomKey(t.room) && job.rooms.some((r) => roomKey(r.number) === roomKey(t.room)) ? roomKey(t.room) : roomKey(roomOf(job, t.xy)) || roomKey(t.room);

export function makeupAir(job, { standards = {}, pressure = null } = {}) {
  const zones = job.zones || [];
  const notes = [];
  const air = jobAir(job);
  const wo = job.air?.winterOutdoorF, ind = job.air?.indoorF;
  const dT = Number.isFinite(wo) && Number.isFinite(ind) ? ind - wo : null;
  const heat = { dT, ok: dT != null && dT > 0 };
  if (!zones.length) return { zones: [], notes, air, heat };
  let pd = pressure;
  if (!pd) { try { pd = pressureDrop(job, { standards }); } catch { pd = null; } }
  // which unit's duct each device hangs on (Pressure Drop's systems: a unit's, a riser's, a box's - a device on a box's
  // discharge is on the duct that feeds the box)
  const src = new Map(), boxFeed = new Map();
  for (const s of pd?.systems || []) {
    if (!s.source?.tag) continue;
    for (const d of s.devices) {
      if (d.kind === 'terminal' && !src.has(d.tag)) src.set(d.tag, { kind: s.source.kind, tag: s.source.tag });
      if (d.kind === 'vav' && !boxFeed.has(d.tag)) boxFeed.set(d.tag, { kind: s.source.kind, tag: s.source.tag });
    }
  }
  const rootOf = (tag) => {
    let at = src.get(tag);
    for (let n = 0; at && at.kind === 'box' && n < 4; n++) at = boxFeed.get(at.tag) || at;
    return at && at.kind !== 'box' ? at.tag : null;
  };
  const unitOf = new Map(), fedBy = new Map();
  for (const t of src.keys()) {
    const u = rootOf(t);
    if (!u) continue;
    unitOf.set(t, u);
    if (!fedBy.has(u)) fedBy.set(u, new Set());
    fedBy.get(u).add(t);
  }
  const units = new Map(job.equipment.map((e) => [roomKey(e.tag), e]));
  const isMakeupUnit = (tag) => { const e = units.get(roomKey(tag)); return MAKEUP_UNIT.test(String(e?.type || '')) || MAKEUP_UNIT.test(String(tag || '')); };
  // the exhaust fans: the schedule's and the takeoff's units, one a tag (the unit's own cfm wins over the schedule's)
  const fans = new Map();
  for (const f of job.schedules?.fans || []) fans.set(roomKey(f.tag), { tag: f.tag, cfm: f.cfm, serves: f.serves, type: f.type });
  for (const e of job.equipment) {
    if (!EXHAUST_FAN.test(`${e.tag} ${e.type}`) && !fans.has(roomKey(e.tag))) continue;
    const was = fans.get(roomKey(e.tag)) || {};
    fans.set(roomKey(e.tag), { tag: e.tag, cfm: e.cfm ?? was.cfm ?? null, serves: e.serves || was.serves || '', type: e.type || was.type || '' });
  }
  const exhaustFans = [...fans.values()].filter((f) => EXHAUST_FAN.test(`${f.tag} ${f.type}`) && f.cfm > 0);
  const takenFan = new Set();
  const rows = zones.map((z) => {
    const inZone = new Set(z.rooms);
    const exhaust = [], makeup = [];
    // a fan that serves the zone: its air, and the grilles on its duct are not counted again
    const skip = new Set();
    for (const f of exhaustFans) {
      if (!names(f.serves, z)) continue;
      if (takenFan.has(roomKey(f.tag))) { notes.push(`${f.tag} names rooms in more than one zone: its air is counted in the first zone that names it`); continue; }
      takenFan.add(roomKey(f.tag));
      exhaust.push({ label: f.tag, cfm: f.cfm, kind: 'fan', tag: f.tag });
      for (const tag of fedBy.get(f.tag) || []) skip.add(tag);
    }
    for (const t of job.terminals) {
      if (!(t.cfm > 0) || !t.xy && !t.room) continue;
      const rm = roomOfTerminal(job, t);
      if (!inZone.has(rm)) continue;
      const item = { label: t.tag, cfm: t.cfm, kind: 'device', tag: t.tag, at: t.xy };
      if (t.sys === 'EA') { if (!skip.has(t.tag)) exhaust.push(item); continue; }
      // (air put in: supply or outside air - a return grille on a make-up unit's riser is not)
      const unit = unitOf.get(t.tag);
      if ((t.sys === 'SA' || t.sys === 'OA') && unit && isMakeupUnit(unit)) makeup.push({ ...item, unit });
    }
    // a make-up unit that serves the zone with no device of the zone drawn on its duct: its own air
    for (const e of job.equipment) {
      if (!isMakeupUnit(e.tag) || !names(e.serves || scheduleServes(job, e.tag), z)) continue;
      if (makeup.some((m) => m.unit === e.tag)) continue;
      const cfm = e.cfm ?? job.schedules?.rtu?.find((r) => roomKey(r.tag) === roomKey(e.tag))?.cfm ?? null;
      if (cfm > 0) makeup.push({ label: `${e.tag} (the unit's air)`, cfm, kind: 'unit', tag: e.tag, unit: e.tag });
    }
    const sum = (l) => l.reduce((a, x) => a + x.cfm, 0);
    const ex = sum(exhaust), mk = sum(makeup);
    const pct = Number.isFinite(z.makeupPct) ? z.makeupPct : BALANCED_PCT;
    const target = (ex * pct) / 100;
    const tol = Number.isFinite(standards?.makeupAir?.toleranceCfm) ? standards.makeupAir.toleranceCfm : 0;
    const diff = mk - target;
    const status = !ex && !mk ? 'empty' : ex && !mk ? 'none' : Math.abs(diff) <= tol + 1e-9 ? 'ok' : diff < 0 ? 'short' : 'over';
    return { id: z.id, name: z.name, rooms: z.rooms.slice(), pct, exhaust: { cfm: ex, items: exhaust }, makeup: { cfm: mk, items: makeup }, target, net: mk - ex, diff, status, tol, btuh: heat.ok && mk > 0 ? heatingBtuh(mk, dT, air.rho) : null };
  });
  const missing = new Set();
  for (const z of zones) for (const r of z.rooms) if (!job.rooms.some((x) => roomKey(x.number) === r)) missing.add(r);
  if (missing.size) notes.push(`Rooms the takeoff does not have: ${[...missing].slice(0, 12).join(', ')}${missing.size > 12 ? ` and ${missing.size - 12} more` : ''}`);
  return { zones: rows, notes: [...new Set(notes)], air, heat };
}

function scheduleServes(job, tag) {
  const r = (job.schedules?.rtu || []).find((x) => roomKey(x.tag) === roomKey(tag));
  return r?.serves || '';
}

const cfmText = (v) => `${Math.round(v).toLocaleString('en-US')} cfm`;

/** The check's problems: a zone whose make-up is outside the band round its target (warn), exhaust with no make-up (warn). */
export function makeupProblems(job, res) {
  const out = [];
  for (const z of res.zones) {
    const items = [...new Set([...z.exhaust.items, ...z.makeup.items].filter((x) => x.kind === 'device').map((x) => itemKey('terminal', x.tag)))];
    const first = [...z.exhaust.items, ...z.makeup.items].find((x) => x.at);
    const at = first ? [first.at[0], first.at[1], job.heights?.ceiling ?? 108] : null;
    const pctWords = z.pct === BALANCED_PCT ? 'its exhaust' : `${z.pct}% of its exhaust`;
    if (z.status === 'none') out.push({ key: `makeup:${z.id}`, kind: 'makeup', sev: 'warn', text: `${z.name}: ${cfmText(z.exhaust.cfm)} of exhaust and no make-up air`, sub: 'No air device in its rooms is on a make-up unit, and no make-up unit names the zone: add one, or the unit\'s Serves', at, items });
    else if (z.status === 'short') out.push({ key: `makeup:${z.id}`, kind: 'makeup', sev: 'warn', text: `${z.name}: make-up ${cfmText(z.makeup.cfm)}, ${cfmText(-z.diff)} short of ${pctWords}`, sub: `Exhaust ${cfmText(z.exhaust.cfm)}, make-up ${cfmText(z.makeup.cfm)} against ${cfmText(z.target)}; the band is ${cfmText(z.tol)} either way`, at, items });
    else if (z.status === 'over') out.push({ key: `makeup:${z.id}`, kind: 'makeup', sev: 'warn', text: `${z.name}: make-up ${cfmText(z.makeup.cfm)}, ${cfmText(z.diff)} over ${pctWords}`, sub: `Exhaust ${cfmText(z.exhaust.cfm)}, make-up ${cfmText(z.makeup.cfm)} against ${cfmText(z.target)}; the band is ${cfmText(z.tol)} either way`, at, items });
  }
  return out;
}
