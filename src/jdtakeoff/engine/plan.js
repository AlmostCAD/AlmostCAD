// A plan view read for the takeoff (pure): its rooms, its air devices (each with its letter, cfm and how it was
// known), its tags, and its VAV boxes - everything with where it sits on the sheet, so the review can show it and the
// takeoff can place it. Duct runs are ducts.js.
//
//   readPlan(page, view, { airTypes, vavTags, ptPerFt }) -> { rooms, devices, tags, vavs, flags }
import { drawnSegs, SegIndex, distToSeg } from './geom.js';
import { findAirDevices, findRoundDevices, findRingDevices, findWallGrilles } from './symbols.js';
import { dropOpenEndBySize, findTags, findTypeTags, findCfmLabels, linkTags } from './tags.js';
import STANDARDS from '../standards.json' with { type: 'json' };

const ROOM_NO = /^[A-Z]{0,2}\d{2,4}(\.\d{1,2})?[A-Z]?$|^[A-Z]{0,2}\d{1,2}\.\d{2,3}$/;
// two characters or more (a lone letter is a tag); written in capitals or not ("OFFICE", "Room")
const NAME = /^[A-Z][A-Za-z0-9 /&().,'#-]+$/;
// (round 7) what stands over a number but names no room: an equipment tag over its cfm (VAV-7 over 835, AH-4 (E) over
// 2750 CFM, EF-9 over 1200), an existing unit's EXIST, a note's sentence over the note's number
const EQUIP_TAG = /^[A-Z]{1,6}-[A-Z0-9]*\d[A-Z0-9-]*(\s*\([A-Z]\))?$/;
const NOT_A_NAME = /^(EXIST(ING)?|NEW|TYP\.?|\([A-Z]\))$/i;
const roomName = (t) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  if (EQUIP_TAG.test(s) || NOT_A_NAME.test(s) || s.split(' ').length > 5) return false;
  // (not in capitals: words written as words - "Room", "Lab" - not a piece OCR made of something, "Me")
  return !/[a-z]/.test(s) || s.split(' ').every((w) => /^[A-Z][a-z]{2,}$|^[\d&/-]+$/.test(w));
};
// a room's code written under its name, a keynote's number under both (PEN B3 / B3 / 17): the code is its number
const ROOM_CODE = /^[A-Z]{1,2}\d{1,3}[A-Z]?$/;

/** The thin line leaving a box (a room tag's frame, a label), followed end to end: its far end, or null. */
export function leaderFromBox(box, segs, index, { pad = 2.5, maxHops = 6, minLen = 3 } = {}) {
  const [x0, y0, x1, y1] = box;
  const near = (x, y) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;
  let start = null;
  for (const i of index.query(x0 - pad, y0 - pad, x1 + pad, y1 + pad)) {
    const g = segs[i];
    const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
    if (L < minLen) continue;
    const a = near(g.x1, g.y1), b = near(g.x2, g.y2);
    if (a === b) continue;
    // not a side of the frame itself (along it)
    const end = a ? [g.x2, g.y2] : [g.x1, g.y1];
    if (!start || L > start.L) start = { g, L, end };
  }
  if (!start) return null;
  const used = new Set([start.g]);
  let [x, y] = start.end;
  for (let hop = 0; hop < maxHops; hop++) {
    let next = null;
    for (const i of index.query(x - 1, y - 1, x + 1, y + 1)) {
      const g = segs[i];
      if (used.has(g) || Math.hypot(g.x2 - g.x1, g.y2 - g.y1) < 0.8) continue;
      if (Math.hypot(g.x1 - x, g.y1 - y) < 0.8) { next = { g, end: [g.x2, g.y2] }; break; }
      if (Math.hypot(g.x2 - x, g.y2 - y) < 0.8) { next = { g, end: [g.x1, g.y1] }; break; }
    }
    if (!next) break;
    used.add(next.g);
    [x, y] = next.end;
  }
  return [x, y];
}

/** Room tags: a room number with its name just above it; where the room is: its leader's end, else the tag. */
export function findRooms(words, lines, segs, index, region, { taken = new Set(), notNames = new Set() } = {}) {
  const inR = (w) => !region || (w.cx >= region[0] && w.cx <= region[2] && w.cy >= region[1] && w.cy <= region[3]);
  const rooms = [];
  const seen = new Set();
  for (const n of words) {
    // a room number (B214A, 101, 2.105): not a word a tag already took (its cfm), not rotated
    if (!ROOM_NO.test(n.t) || taken.has(n) || !inR(n) || n.ang % 360 !== 0) continue;
    // (round 7) not a cfm label's number ("2750 CFM")
    const own = lines.find((l) => l.words?.includes(n));
    if (own && /\bCFM\b/i.test(own.t)) continue;
    const above = lines
      .filter((l) => l.cy > n.cy && l.cy - n.cy < 2.4 * n.size && Math.abs(l.cx - n.cx) < 4 * n.size && !l.words.includes(n) && NAME.test(l.t) && roomName(l.t) && !notNames.has(l.t.trim()) && Math.abs(l.size - n.size) < 0.35 * n.size)
      .sort((a, b) => a.cy - b.cy);
    if (!above.length) continue;
    // (round 7) not the last line of a note's sentence ("... HEATING WATER PIPING." over the next note's number): a
    // longer line of the note just over it
    if (lines.some((q) => q !== above[0] && q.cy > above[0].cy && q.cy - above[0].cy < 1.8 * n.size && Math.abs(q.x0 - above[0].x0) < 2 * n.size && String(q.t || '').trim().split(/\s+/).length > 5)) continue;
    // a name of two lines: the line above the first one, close and alike
    let name = above[0].t, number = n.t;
    const second = lines.find((l) => l !== above[0] && l.cy > above[0].cy && l.cy - above[0].cy < 1.6 * n.size && Math.abs(l.cx - above[0].cx) < 3 * n.size && NAME.test(l.t) && roomName(l.t) && Math.abs(l.size - n.size) < 0.35 * n.size);
    if (ROOM_CODE.test(above[0].t.trim())) {
      // (round 7) a room's code over the number (PEN B3 / B3 / 17: the 17 a keynote's): the code is the room's number,
      // the line over it its name; a code with no name over it names no room
      if (!second) continue;
      number = above[0].t.trim();
      name = second.t;
    } else if (second) name = `${second.t} ${name}`;
    name = name.replace(/\s+/g, ' ').trim();
    if (seen.has(`${number}|${name}`)) continue;
    seen.add(`${number}|${name}`);
    const tagBox = [Math.min(n.x0, above[0].x0) - 1, n.y0 - 1, Math.max(n.x1, above[0].x1) + 1, (second || above[0]).y1 + 1];
    const end = leaderFromBox([n.x0, n.y0, n.x1, n.y1], segs, index, { pad: 3 });
    const far = end && Math.hypot(end[0] - n.cx, end[1] - n.cy) > 2 * n.size ? end : null;
    rooms.push({ number, name, x: far ? far[0] : n.cx, y: far ? far[1] : n.cy, tag: [n.cx, n.cy], tagBox, leader: !!far, word: n });
  }
  return rooms;
}

/** VAV box labels (the schedule's tags) on the plan: where each label is. */
export function findVavs(words, vavTags, region) {
  const inR = (w) => !region || (w.cx >= region[0] && w.cx <= region[2] && w.cy >= region[1] && w.cy <= region[3]);
  const known = new Set(vavTags || []);
  const out = [];
  for (const w of words) {
    if (!inR(w)) continue;
    if (!(known.has(w.t) || (!known.size && /^(VAV|FPB|TU|CAV)-?[\w-]+$/.test(w.t)))) continue;
    out.push({ tag: w.t, x: w.cx, y: w.cy, label: [w.x0, w.y0, w.x1, w.y1], word: w });
  }
  return out;
}

/** The heaviest pen of the lines lying in a box (pt; -1 when none). */
function heaviest(box, { segs, index, paths }, pad = 0.5) {
  let w = -1;
  for (const i of index.query(box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad)) {
    const s = segs[i];
    const inb = (x, y) => x >= box[0] - pad && x <= box[2] + pad && y >= box[1] - pad && y <= box[3] + pad;
    if (inb(s.x1, s.y1) && inb(s.x2, s.y2)) w = Math.max(w, paths?.[s.p]?.w ?? -1);
  }
  return w;
}

/**
 * Air devices drawn in a lighter pen than the new ones (round 7, a renovation: the new diffusers' symbols, with their
 * type letters, in a 0.84 pt pen, the existing ones in 0.36): existing, not new work - marked (d.existing, t.existing)
 * and left out of the takeoff, said in a flag. Only where the devices typed by their tags are drawn heavier (a set
 * drawing every symbol in one pen has none); a device typed by its size alone can be existing. A cfm tag with no
 * device found is existing when what its leader ends on is all thin, or, with no leader, when every line within 2 ft
 * of it is.
 */
export function existingDevices(devices, tags, ctx, thin = 0.45) {
  // (typed by a tag: a type taken from the face size alone says nothing of the pen - an existing diffuser of a new
  // type's size took that type when the schedule's face sizes were read, round 7)
  const byTag = (d) => d.letter && d.how && d.how !== 'size';
  const pens = devices.filter(byTag).map((d) => heaviest([d.x0, d.y0, d.x1, d.y1], ctx));
  if (!pens.length || Math.min(...pens) < 0.6) return;
  for (const d of devices) {
    if (byTag(d)) continue;
    const w = heaviest([d.x0, d.y0, d.x1, d.y1], ctx);
    if (w > 0 && w <= thin) d.existing = true;
  }
  const r = (ctx.ptPerFt || 9) * 0.75;
  for (const t of tags) {
    if (t.letter || t.devices?.length || !t.leader) continue;
    const w = heaviest([t.leader[0] - r, t.leader[1] - r, t.leader[0] + r, t.leader[1] + r], ctx);
    if (w > 0 && w <= thin) t.existing = true;
  }
  // a cfm label with no leader and no device found (a sidewall register on an existing duct: its box is no lay-in
  // face): existing when every line within 2 ft of it - one passing by included - is thin
  const R = (ctx.ptPerFt || 9) * 2;
  for (const t of tags) {
    if (t.letter || t.devices?.length || t.leader || t.existing || t.style !== 'cfm') continue;
    const h = (t.r || 0) + R;
    let w = -1;
    for (const i of ctx.index.query(t.cx - h, t.cy - h, t.cx + h, t.cy + h)) w = Math.max(w, ctx.paths?.[ctx.segs[i].p]?.w ?? -1);
    if (w > 0 && w <= thin) t.existing = true;
  }
}

/**
 * Reads one plan view. page = setread's page; view = one of its sheet's views (or null: the whole sheet); opts:
 * { airTypes: { letter: { service, faceIn: { w, d }, neckIn } } (the air device schedule), vavTags: [tag],
 * ptPerFt (else the view's) }.
 */
export function readPlan(page, view, { airTypes = {}, vavTags = [], ptPerFt = null } = {}) {
  const pg = page.pg;
  const region = view ? [view.x0, view.y0, view.x1, view.y1] : pg.view;
  const ppf = ptPerFt || view?.ptPerFt || null;
  const pad = 30;
  const segs = drawnSegs(pg).filter((s) => Math.max(s.x1, s.x2) >= region[0] - pad && Math.min(s.x1, s.x2) <= region[2] + pad && Math.max(s.y1, s.y2) >= region[1] - pad && Math.min(s.y1, s.y2) <= region[3] + pad);
  const index = new SegIndex(segs);
  const flags = [];
  // the face sizes the schedule names, in points at this scale
  const types = {};
  const faces = [];
  for (const [letter, t] of Object.entries(airTypes)) {
    const facePt = t.faceIn && ppf ? [(t.faceIn.w / 12) * ppf, (t.faceIn.d / 12) * ppf] : null;
    // (round 7) how long a register on a duct's side is drawn along the duct: its neck's or its face's width
    const rectNeck = t.neck && t.neck.shape !== 'round' ? [t.neck.w, t.neck.d] : [];
    const wallPt = ppf ? [...rectNeck, t.faceIn?.w, t.faceIn?.d].filter((v) => v > 0).map((v) => (v / 12) * ppf) : [];
    types[letter] = { service: t.service, facePt, neckIn: t.neckIn ?? null, wallPt, ...(t.faceIn?.round ? { roundFace: true } : {}), ...(t.openEnd ? { openEnd: true } : {}) };
    if (facePt && !faces.some(([a, b]) => Math.abs(a - facePt[0]) < 0.3 && Math.abs(b - facePt[1]) < 0.3)) faces.push(facePt);
  }
  // a schedule that gives no face size (it lists necks only): the lay-in modules are looked for (standards.json) -
  // and only a box a tag or a cfm label reaches counts (a damper's box on a duct is drawn the same size)
  const guessedFaces = !!ppf && !faces.length;
  if (guessedFaces) {
    for (const [a, b] of STANDARDS.plan?.layInFacesIn?.value || []) faces.push([(a / 12) * ppf, (b / 12) * ppf]);
  }
  if (!ppf) flags.push('no scale for this view: air devices are not measured');
  const inside = (o) => o.cx >= region[0] && o.cx <= region[2] && o.cy >= region[1] && o.cy <= region[3];
  // (drawn in black: a box in the screened grey of the architecture under the ductwork - a shower, a cabinet - is not one)
  const darkSeg = (sg) => {
    const p = page.pg.paths[sg.p];
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec((p && (p.paint === 'f' ? p.fill : p.color)) || '#000000');
    return !m || 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) < 64;
  };
  let devices = faces.length ? findAirDevices(segs.filter(darkSeg), faces).filter(inside) : [];
  // (round 7) round devices: an X in a ring of a square or round face the schedule names - a corridor's duct mounted
  // diffusers drawn round were never found, and their "TYP. OF n" tag stacked them all at its leader
  const roundSizes = [];
  for (const t of Object.values(types)) {
    if (t.facePt && Math.abs(t.facePt[0] - t.facePt[1]) < 0.5) roundSizes.push({ dia: t.facePt[0], face: true });
  }
  if (roundSizes.length && !guessedFaces) {
    const inBox = (r) => devices.some((d) => r.cx > d.x0 && r.cx < d.x1 && r.cy > d.y0 && r.cy < d.y1);
    // (0.119.0) a ring with words inside it is a section or detail callout ("2" over "M101 | M201"), never a device: a
    // diffuser's tag is written beside it
    const words = page.words || [];
    const callout = (r) => words.some((w) => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return Math.hypot(cx - r.cx, cy - r.cy) < 0.75 * r.w / 2 && /[0-9A-Z]/i.test(w.t || ''); });
    // (0.119.0) and an X picked out of cross-hatching (a flexible connector's hatch: rows of short parallel strokes) is
    // none either: a diffuser's X has a stroke or two each way
    const hatched = (r) => {
      const up = [], down = [];
      for (const g of segs) {
        const dx = g.x2 - g.x1, dy = g.y2 - g.y1, L = Math.hypot(dx, dy);
        if (L < 6 || L > r.w || Math.abs(Math.abs(dx) - Math.abs(dy)) > 0.25 * L) continue;
        if (Math.hypot((g.x1 + g.x2) / 2 - r.cx, (g.y1 + g.y2) / 2 - r.cy) > r.w / 2) continue;
        (dx * dy > 0 ? up : down).push(L);
      }
      // eight strokes or more one way, all about one length
      const rows = (Ls) => { if (Ls.length < 8) return false; const m = Ls.slice().sort((a, b) => a - b)[Ls.length >> 1]; return Ls.filter((L) => Math.abs(L - m) <= 0.1 * m).length >= 8; };
      return rows(up) || rows(down);
    };
    devices.push(...findRoundDevices(segs.filter(darkSeg), roundSizes).filter(inside).filter((r) => !inBox(r) && !callout(r) && !hatched(r)));
  }
  // (tk1) round devices drawn as circles with no X - a face ring with its neck ring inside it - where the schedule names
  // a round face, or a round neck and no face
  if (ppf) {
    const necks = [...new Set(Object.values(types).filter((t) => t.neckIn > 0 && !t.openEnd).map((t) => (t.neckIn / 12) * ppf))];
    const rfaces = Object.values(types).filter((t) => t.roundFace && t.facePt).map((t) => t.facePt[0]);
    if (rfaces.length || necks.length) {
      const inAny = (r) => devices.some((d) => Math.hypot(d.cx - r.cx, d.cy - r.cy) < 0.6 * Math.max(d.w, r.w) || (r.cx > d.x0 && r.cx < d.x1 && r.cy > d.y0 && r.cy < d.y1));
      const words = page.words || [];
      const callout = (r) => words.some((w) => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return Math.hypot(cx - r.cx, cy - r.cy) < 0.75 * r.w / 2 && /[0-9A-Z]/i.test(w.t || ''); });
      devices.push(...findRingDevices(segs.filter(darkSeg), { necks: rfaces.length ? [] : necks, faces: rfaces }, { curves: page.pg.curves }).filter(inside).filter((r) => !inAny(r) && !callout(r)));
    }
  }
  // (round 7) registers on a duct's side (duct mounted): a box against a duct's wall as long as a type's neck or face
  // is wide - kept only where a tag reaches one
  const wallLens = [...new Set(Object.values(types).flatMap((t) => t.wallPt))];
  if (wallLens.length) {
    const inBox = (r) => devices.some((d) => r.cx > d.x0 && r.cx < d.x1 && r.cy > d.y0 && r.cy < d.y1);
    devices.push(...findWallGrilles(segs.filter(darkSeg), wallLens, { ppf }).filter(inside).filter((r) => !inBox(r)));
  }
  const tags = findTags(page.words, segs, index, { letters: new Set(Object.keys(airTypes)), region });
  // tags that write a type with its cfm under it: over a bar, or in an oval (side-wall registers on a duct are often
  // no more than their tag)
  const diamondWords = new Set(tags.flatMap((t) => [t.word, t.cfmWord, t.typWord].filter(Boolean)));
  tags.push(...findTypeTags(page.words, segs, index, { letters: new Set(Object.keys(airTypes)), region, taken: diamondWords, paths: pg.paths, lines: page.lines }));
  // the cfm labels of a set that writes no device types ("150" over "CFM" beside the device)
  const tagWords = new Set(tags.flatMap((t) => [t.word, t.cfmWord, t.typWord].filter(Boolean)));
  tags.push(...findCfmLabels(page.words, page.lines, { letters: new Set(Object.keys(airTypes)), region, taken: tagWords, reachFt: STANDARDS.plan?.cfmLabelReachFt?.value ?? 4 }));
  linkTags(tags, devices, types, { ptPerFt: ppf });
  existingDevices(devices, tags, { segs, index, paths: page.pg.paths, ptPerFt: ppf });
  for (const t of tags) if (t.style === 'cfm' && !t.letter) for (const d of t.devices) d.flags.push('no type on the plan: its cfm label only');
  if (guessedFaces) devices = devices.filter((d) => d.tag != null);
  else devices = devices.filter((d) => !d.wall || d.tag != null);
  // (round 11) a box only the open-ended duct's row fits by its size (that row gives no face, so anything fits it) is no
  // device: the drawing of a runout's end - a 45-degree elbow's piece and its flex into the diffuser beside it read as a
  // box with an X. A runout ending there was read "open ended" and its diffuser was fed off it instead.
  devices = dropOpenEndBySize(devices, types);
  for (const t of tags) {
    if (!t.unknownType) continue;
    const f = `type ${t.letter} is not on the air device schedule`;
    t.flags.push(f);
    for (const d of t.devices) d.flags.push(f);
  }
  const taken = new Set(tags.flatMap((t) => [t.word, t.cfmWord, t.typWord].filter(Boolean)));
  // (an air device's type over its cfm - "R5" over "1000" - is no room's name over its number)
  const rooms = findRooms(page.words, page.lines, segs, index, region, { taken, notNames: new Set(Object.keys(airTypes)) });
  const vavs = findVavs(page.words, vavTags, region);
  // each device's room: the room point nearest it (a room tag's leader ends inside its room)
  for (const d of devices) {
    let best = null, bd = Infinity;
    for (const r of rooms) {
      const dd = Math.hypot(r.x - d.cx, r.y - d.cy);
      if (dd < bd) { bd = dd; best = r; }
    }
    d.room = best && ppf && bd < 25 * ppf ? best.number : null;
  }
  return { region, ptPerFt: ppf, rooms, devices, tags, vavs, flags, segs, index };
}

export { distToSeg };
