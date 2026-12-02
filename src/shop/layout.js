// SHOP workspace: the shop floor's layout — which machines stand where — and the machines' sizes and speeds from the
// shop's own numbers (Preferences > Shop Machines) over the generic ones (machines.json). Pure: no DOM, no three.js.
//
//   prefs.shop = { machines: [{ id, type, x, y, rot, name? }], floor: { x, y } | null, labels, arrows }
//     x, y = where the machine's origin (the middle of its footprint) stands on the floor, inches from the floor's
//     front-left corner; rot = degrees about the vertical (0, 90, 180, 270); floor = its size (null: sized to fit).
//   layoutOf(prefs, footprintOf)      -> { machines, floor, labels, arrows, custom } (cleaned; the generic shop when
//                                        the shop has not arranged its own); a machine may carry hidden: true
//   autoArrange(items, footprintOf)   -> machines placed in rows (cutting at the back, forming, joining at the front);
//                                        items = types, or { id, type } entries (each keeps its id)
//   placementProblem(layout, m, footprintOf) -> null | { kind: 'overlap', other } | { kind: 'off' }
//   machineParams(type, prefs)        -> build params: the generic sizes, the shop's own where entered
//   shopSpeeds(type, prefs)           -> { rapid, pierce, feed, ... , fromShop }  (in/min, seconds)
//   footprintRect(m, fp)              -> the plan rectangle a placed machine covers
//   freeSpot(layout, type, footprintOf) -> { x, y } clear of the other machines
import SIZES from './machines.json' with { type: 'json' };

export const MACHINE_TYPES = Object.keys(SIZES.machines);
const L = SIZES.layout;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => (finite(v) && v > 0 ? v : null);

/** The plan rectangle a placed machine covers: its footprint turned by rot about its origin, moved to x, y. */
export function footprintRect(m, fp) {
  const t = ((Math.round((m.rot || 0) / 90) % 4) + 4) % 4;
  const c = [[fp.x0, fp.y0], [fp.x1, fp.y1]].map(([x, y]) => {
    if (t === 1) return [-y, x];
    if (t === 2) return [-x, -y];
    if (t === 3) return [y, -x];
    return [x, y];
  });
  return {
    x0: m.x + Math.min(c[0][0], c[1][0]), x1: m.x + Math.max(c[0][0], c[1][0]),
    y0: m.y + Math.min(c[0][1], c[1][1]), y1: m.y + Math.max(c[0][1], c[1][1]),
  };
}

const overlaps = (a, b, gap = 0) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;

/**
 * Machines arranged in rows the way a duct shop flows: cutting along the back wall, forming in the middle, joining
 * at the front (types not in any row go in a last row). Each row runs left to right with an aisle between machines;
 * the operator side (-y) of every machine faces the front.
 * @param items machine types in the order to place them (repeats allowed), or the layout's { id, type } entries
 *   (each placed machine keeps its id; a bare type gets the type as its id, then type-2, type-3 ...)
 * @param footprintOf (type) -> { x0, x1, y0, y1 } of that machine's model
 * @returns [{ id, type, x, y, rot }]
 */
export function autoArrange(items, footprintOf) {
  const left = items.map((it) => (typeof it === 'string' ? { type: it } : { id: it.id, type: it.type }));
  const rows = L.rows.map((r) => {
    const out = [];
    for (const t of r) {
      for (let i = left.findIndex((q) => q.type === t); i >= 0; i = left.findIndex((q) => q.type === t)) { out.push(left[i]); left.splice(i, 1); }
    }
    return out;
  });
  if (left.length) rows.push(left);
  const placed = [];
  const counts = {};
  // back row first: rows are stacked from the front (y = margin) to the back, so the last row listed is the front
  let y = L.margin;
  for (const row of [...rows].reverse()) {
    if (!row.length) continue;
    const fps = row.map((it) => footprintOf(it.type));
    const depth = Math.max(...fps.map((f) => f.y1 - f.y0));
    let x = L.margin;
    row.forEach((it, i) => {
      const f = fps[i], t = it.type;
      counts[t] = (counts[t] || 0) + 1;
      // the machine's front lines up with the row's front; its footprint starts at x
      placed.push({ id: it.id ?? (counts[t] > 1 ? `${t}-${counts[t]}` : t), type: t, x: x - f.x0, y: y - f.y0, rot: 0 });
      x += f.x1 - f.x0 + L.aisle;
    });
    y += depth + L.rowGap;
  }
  return placed;
}

/** The floor that holds every machine with the margin all round, in whole grid squares. */
export function floorFor(machines, footprintOf) {
  let x1 = 0, y1 = 0;
  for (const m of machines) {
    const r = footprintRect(m, footprintOf(m.type));
    x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1);
  }
  const g = L.grid;
  return { x: Math.max(g * 4, Math.ceil((x1 + L.margin) / g) * g), y: Math.max(g * 4, Math.ceil((y1 + L.margin) / g) * g) };
}

/**
 * The layout from the preferences, cleaned: unknown types and broken entries dropped, ids made unique, rotations
 * snapped to quarter turns. No layout of the shop's own yet: the generic shop (every machine, arranged in rows).
 * @returns { machines, floor: {x, y}, floorSet (the shop typed its size), labels, arrows, custom (the shop's own) }
 */
export function layoutOf(prefs, footprintOf) {
  const s = prefs?.shop && typeof prefs.shop === 'object' ? prefs.shop : {};
  const seen = new Set();
  let machines = Array.isArray(s.machines) ? s.machines.filter((m) => m && MACHINE_TYPES.includes(m.type) && finite(m.x) && finite(m.y)).map((m) => {
    let id = String(m.id || m.type);
    for (let k = 2; seen.has(id); k++) id = `${m.type}-${k}`;
    seen.add(id);
    const out = { id, type: m.type, x: m.x, y: m.y, rot: (((Math.round((m.rot || 0) / 90) * 90) % 360) + 360) % 360 };
    if (typeof m.name === 'string' && m.name.trim()) out.name = m.name.trim().slice(0, 80);
    if (m.hidden === true) out.hidden = true;
    return out;
  }) : null;
  const custom = !!machines;
  if (!machines) machines = autoArrange(MACHINE_TYPES, footprintOf);
  const f = s.floor && pos(s.floor.x) && pos(s.floor.y) ? { x: s.floor.x, y: s.floor.y } : null;
  return { machines, floor: f || floorFor(machines, footprintOf), floorSet: !!f, labels: s.labels !== false, arrows: s.arrows !== false, custom };
}

/** The layout as it is stored in prefs.shop (what layoutOf reads back). */
export function layoutToPrefs(layout) {
  return {
    machines: layout.machines.map((m) => ({ id: m.id, type: m.type, x: round(m.x), y: round(m.y), rot: m.rot || 0, ...(m.name ? { name: m.name } : {}), ...(m.hidden ? { hidden: true } : {}) })),
    floor: layout.floorSet ? { x: layout.floor.x, y: layout.floor.y } : null,
    labels: layout.labels !== false, arrows: layout.arrows !== false,
  };
}
const round = (v) => Math.round(v * 1000) / 1000;

/** A spot for a new machine: the first place along the front rows (left to right, front to back) clear of the
 *  others by an aisle and inside the floor; else just past the right end of everything. -> { x, y } (its origin) */
export function freeSpot(layout, type, footprintOf) {
  const fp = footprintOf(type);
  const rects = layout.machines.map((m) => footprintRect(m, footprintOf(m.type)));
  const w = fp.x1 - fp.x0, d = fp.y1 - fp.y0;
  const step = L.grid / 2;
  for (let y = L.margin; y + d <= layout.floor.y - L.margin / 2; y += step) {
    for (let x = L.margin; x + w <= layout.floor.x - L.margin / 2; x += step) {
      const r = { x0: x, x1: x + w, y0: y, y1: y + d };
      if (!rects.some((q) => overlaps(r, q, L.aisle - 1e-6))) return { x: x - fp.x0, y: y - fp.y0 };
    }
  }
  const right = rects.reduce((a, r) => Math.max(a, r.x1), L.margin);
  return { x: right + L.aisle - fp.x0, y: L.margin - fp.y0 };
}

/**
 * What is wrong with a machine standing where `m` says (m: a layout entry, moved or turned, possibly not in the layout
 * yet): it stands on another machine ({ kind: 'overlap', other: that one's id }), or off the floor ({ kind: 'off' }:
 * in front of or left of the floor's corner, past a floor the shop sized, or farther than LAYOUT.maxFloor), else null.
 * A hidden machine is not in the way (it is not shown).
 */
export function placementProblem(layout, m, footprintOf) {
  const r = footprintRect(m, footprintOf(m.type));
  const tol = 1e-6;
  if (![r.x0, r.x1, r.y0, r.y1].every(finite)) return { kind: 'off' };
  if (r.x0 < -tol || r.y0 < -tol || r.x1 > L.maxFloor + tol || r.y1 > L.maxFloor + tol) return { kind: 'off' };
  if (layout.floorSet && (r.x1 > layout.floor.x + tol || r.y1 > layout.floor.y + tol)) return { kind: 'off' };
  for (const q of layout.machines) {
    if (q.id === m.id || q.hidden) continue;
    if (overlaps(r, footprintRect(q, footprintOf(q.type)), -tol)) return { kind: 'overlap', other: q.id };
  }
  return null;
}

/** Machines whose footprints overlap another's: Set of ids (shown red while dragging, listed by the checks). Hidden
 *  machines are left out (they are not shown). */
export function overlapping(layout, footprintOf) {
  const rects = layout.machines.filter((m) => !m.hidden).map((m) => [m.id, footprintRect(m, footprintOf(m.type))]);
  const out = new Set();
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (overlaps(rects[i][1], rects[j][1], -1e-6)) { out.add(rects[i][0]); out.add(rects[j][0]); }
    }
  }
  return out;
}

/**
 * Build params for one machine: the generic sizes, then the shop's own numbers where it entered them in
 * Preferences > Shop Machines (prefs.fab): the cutting machines' tables, the brake's length and tons, the shear's
 * blade, the roll formers' stations and the rolls' length.
 */
export function machineParams(type, prefs) {
  const base = { ...(SIZES.machines[type] || {}) };
  const f = prefs?.fab && typeof prefs.fab === 'object' ? prefs.fab : {};
  if (type === 'plasma' || type === 'laser') {
    const c = f.cutting?.[type];
    if (pos(c?.x) && pos(c?.y)) { base.bedX = Math.max(c.x, c.y); base.bedY = Math.min(c.x, c.y); }
  } else if (type === 'brake') {
    if (pos(f.brake?.length)) base.length = f.brake.length;
    if (pos(f.brake?.tons)) base.tons = f.brake.tons;
  } else if (type === 'shear') {
    if (pos(f.shear?.length)) base.length = f.shear.length;
  } else if (type === 'tdc' || type === 'pittsburgh' || type === 'edger' || type === 'beader') {
    // the stations keep the generic machine's pitch: more stations make a longer machine, fewer a shorter one
    if (pos(f[type]?.stations)) {
      const n = Math.max(1, Math.round(f[type].stations)), pitch = base.length / base.stations;
      base.length = Math.max(36, Math.round(pitch * n));
      base.stations = n;
    }
  } else if (type === 'rolls') {
    if (pos(f.rolls?.length)) base.rollLength = f.rolls.length;
  } else if (type === 'spotWelder') {
    if (pos(f.spotWelder?.throat)) base.throat = f.spotWelder.throat;
  }
  return base;
}

/**
 * How fast a machine runs in the simulations: the shop's numbers where entered, else the generic display speeds.
 * -> { rapid, pierce (plasma / laser), feed (roll formers, rolls; in/min — the shop enters ft/min), weld, fromShop: { [key]: true } }
 */
export function shopSpeeds(type, prefs) {
  const f = prefs?.fab && typeof prefs.fab === 'object' ? prefs.fab : {};
  const g = SIZES.speeds;
  const fromShop = {};
  const take = (key, v, d) => { if (pos(v)) { fromShop[key] = true; return v; } return d; };
  const out = { fromShop };
  if (type === 'plasma' || type === 'laser') {
    const c = f.cutting?.[type] || {};
    out.rapid = take('rapid', c.rapid, g.rapid);
    out.pierce = take('pierce', c.pierce, g.pierce);
  } else if (type === 'rolls') {
    out.feed = take('feed', pos(f.rolls?.feedFpm) ? f.rolls.feedFpm * 12 : null, g.rollsFeed);
  } else if (type === 'tdc' || type === 'pittsburgh' || type === 'edger' || type === 'beader') {
    out.feed = take('feed', pos(f[type]?.feedFpm) ? f[type].feedFpm * 12 : null, g.rollFeed);
  } else if (type === 'weldTable') {
    out.weld = take('weld', f.weld?.travel, g.weld);
  }
  return out;
}

/** The thickest sheet a forming machine takes, from the shop's numbers (inches), or null when not entered. */
export function machineLimit(type, prefs) {
  const f = prefs?.fab && typeof prefs.fab === 'object' ? prefs.fab : {};
  return pos(f[type]?.maxT) ?? null;
}

export const LAYOUT = L;
