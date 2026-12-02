// The shop's gauge schedule and each duct's pressure class (pure, Node-tested) - 0.74.0, the Shop Drawing Check.
//
// The gauge a shop makes duct in by its longest side, for each SMACNA pressure class, is kept in Preferences > Takeoff
// Standards as one line per class, written the shop's way: "24 to 30, 22 to 54, 20 to 84, 18" - a gauge up to a width
// (inches), and a last gauge with no width for the rest. Nothing is filled in to start: SMACNA's construction schedules
// give a gauge with its reinforcement and joint, and which of them a shop builds to is the shop's to say.
//
//   GAUGE_CLASSES -> the classes a line can be kept for (in. wg, either sign: as shoptables.js PRESSURE_CLASSES)
//   parseGauges(text) -> [{ upTo (inches, Infinity for the rest), gauge: '24' }] widths rising, [] for a blank, or null
//       when it does not read (a gauge is a number from 10 to 30, a width a length in inches)
//   gaugeText(rows) -> the line again
//   gaugeSchedule(prefs) -> { '2': rows, ... } the classes filled in (shopcheck.js)
//   gaugeFor(rows, width) -> the gauge for a duct whose longest side is `width`, or null past the last width
//   downstreamOfBoxes(job) -> Set of the runs a VAV box feeds: the outlet lines and every branch off them
//   pressureOfPieces(job, rows) -> (shop piece) => its pressure class (in. wg, signed) from the construction table's
//       rows ({ system, pressure }: the sheet's DUCT CONSTRUCTION table, else constructionRows' own), or null
import { PRESSURE_CLASSES, pressureValue, rowSystem } from './shoptables.js';

export const GAUGE_CLASSES = PRESSURE_CLASSES;

/** A class's key in the schedule ('0.5', '1', '2' ...): the class whatever its sign. */
export const classKey = (v) => (Number.isFinite(v) ? String(Math.abs(v)) : '');

const widthOf = (t) => {
  const s = String(t).trim().replace(/\s*(in(ch(es)?)?|")\s*$/i, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
};
const gaugeOf = (t) => {
  const s = String(t).trim().replace(/\s*(ga(uge)?)\s*$/i, '');
  if (!/^\d{1,2}$/.test(s)) return null;
  const g = Number(s);
  return g >= 10 && g <= 30 ? String(g) : null;
};

/** A class's line read (see the header). */
export function parseGauges(text) {
  const t = String(text ?? '').trim();
  if (!t) return [];
  const out = [];
  const parts = t.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const m = /^(.+?)\s+(?:to|up to|<=?|-)\s+(.+)$/i.exec(parts[i]);
    if (!m) {
      // the last, with no width: the rest
      const g = gaugeOf(parts[i]);
      if (!g || i !== parts.length - 1) return null;
      out.push({ upTo: Infinity, gauge: g });
      continue;
    }
    const g = gaugeOf(m[1]), w = widthOf(m[2]);
    if (!g || !(w > 0)) return null;
    if (out.length && w <= out[out.length - 1].upTo) return null;
    out.push({ upTo: w, gauge: g });
  }
  return out;
}

/** The line of a class's rows. */
export function gaugeText(rows) {
  return (rows || []).map((r) => (Number.isFinite(r.upTo) ? `${r.gauge} to ${r.upTo}` : r.gauge)).join(', ');
}

/** The classes filled in, read: { '2': rows } (prefs.takeoff.gauges keeps the lines). */
export function gaugeSchedule(prefs) {
  const lines = prefs?.takeoff?.gauges || {};
  const out = {};
  for (const [k, text] of Object.entries(lines)) {
    const rows = parseGauges(text);
    if (rows?.length) out[k] = rows;
  }
  return out;
}

/** The gauge for a longest side (null past the last width). */
export function gaugeFor(rows, width) {
  if (!Array.isArray(rows) || !(width > 0)) return null;
  for (const r of rows) if (width <= r.upTo + 1e-9) return r.gauge;
  return null;
}

/** The runs a VAV box feeds (see the header). */
export function downstreamOfBoxes(job) {
  const runs = job?.runs || [];
  const out = new Set(runs.filter((r) => r.start?.k === 'vav_out').map((r) => r.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const r of runs) {
      if (out.has(r.id)) continue;
      if (r.start?.k === 'tap' && out.has(r.start.on)) { out.add(r.id); grew = true; }
    }
  }
  return out;
}

/** Each shop piece's pressure class (see the header). */
export function pressureOfPieces(job, rows) {
  const runs = new Map((job?.runs || []).map((r) => [r.id, r]));
  const read = (rows || []).map((r) => ({ ...rowSystem(r.system), v: pressureValue(r.pressure) })).filter((r) => r.sys && Number.isFinite(r.v));
  const down = downstreamOfBoxes(job);
  return (piece) => {
    const r = runs.get(piece?.run);
    const sys = r?.sys || piece?.sys || null;
    if (!sys) return null;
    const own = String(r?.scope?.system || '').trim().toUpperCase();
    const mine = read.filter((x) => x.sys === sys);
    const named = own ? mine.filter((x) => x.own === own) : [];
    let pool = named.length ? named : mine.filter((x) => !x.own);
    if (!pool.length) pool = mine;
    if (!pool.length) return null;
    if (sys === 'SA' && pool.some((x) => x.side)) {
      const side = down.has(r?.id) ? 'down' : 'up';
      const hit = pool.find((x) => x.side === side);
      if (hit) return hit.v;
    }
    return (pool.find((x) => !x.side) || pool[0]).v;
  };
}
