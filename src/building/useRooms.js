// BUILDING > SEND > Use Rooms in Takeoff, also TAKEOFF > CHECK > COORDINATE (0.105.0): the building's rooms - their real edges, names,
// numbers and each room's ceiling height - into the takeoff's rooms, merged by number, in one undo step. The building level that
// matches the takeoff is the one at the takeoff's Export IFC elevation (when the design says it), the one it is named for, or the
// only one with rooms; else the person picks (a question written like TAKEOFF's WHICH LEVEL). The outlines are carried through
// the Model Placement every loaded model uses (clash.js modelMatrix), so a takeoff opened from an IFC model is already lined up
// and a sheet takeoff uses Model Placement…. Pure parts: takeoffLink.js.
import { toast, ask } from '../ui/dom.js';
import { modelMatrix } from '../takeoff/clash.js';
import { ifcSettings } from '../takeoff/ifcui.js';
import { setBuildingRooms } from '../takeoff/edit.js';
import { levelForTakeoff, roomsForTakeoff, mergeWords } from './takeoffLink.js';
import { buildingSource } from './liveHost.js';

const NO_BUILDING = 'Open a building model first (BUILDING > OPEN > Open Building Model)';
const NO_TAKEOFF = 'Open a takeoff first (SHEETS > Open Takeoff)';

/**
 * -> { level, total, matched, added, left_out_far, left_out_no_number, no_ceiling, words } or null (nothing done: said in a toast).
 * `level`: a building level's id or name (the AI's); `choose: false` never asks (a question needs a person: the answer says which levels).
 */
export async function useRoomsInTakeoff(app, { level = null, choose = true, quiet = false } = {}) {
  const say = (t, k = 'info', ms) => { if (!quiet) toast(t, k, ms); };
  const tws = app.takeoffWs;
  // (0.106.0) the live building: what is drawn and what was opened, together
  try { await app.buildingLive?.ensure(); } catch (e) { console.warn('building', e); }
  const src = buildingSource(app);
  if (!src) { say(NO_BUILDING); return { error: NO_BUILDING }; }
  if (!tws?.job) { say(NO_TAKEOFF); return { error: NO_TAKEOFF }; }
  const b = src.building;
  const s = ifcSettings(tws);
  const job = tws.job;
  const saved = app.doc.data.takeoff?.ifc || {};
  const known = Number.isFinite(saved.elevation) || (!!job.level && Number.isFinite(job.heights?.levels?.[job.level]));
  const name = (typeof saved.level === 'string' && saved.level.trim()) || job.level || '';
  let lv;
  if (level) {
    const w = String(level).trim().toLowerCase();
    const hit = b.levels.find((l) => l.id === level) || b.levels.find((l) => String(l.name).trim().toLowerCase() === w);
    if (!hit) { const why = `level: no level "${level}" (${b.levels.map((l) => `"${l.name}"`).join(', ')})`; say(why, 'error'); return { error: why }; }
    lv = { level: { id: hit.id, name: hit.name } };
  } else lv = levelForTakeoff(b, { elevation: s.elevation, known, name });
  if (lv.why) { say(lv.why, 'info'); return { error: lv.why }; }
  if (lv.choose) {
    const names = lv.choose.map((l) => l.name);
    if (!choose) return { error: `Which level is this takeoff on? One of: ${names.map((n) => `"${n}"`).join(', ')} (level)`, levels: names };
    const key = await ask('WHICH LEVEL', `The building has rooms on ${lv.choose.length} levels. Which one is this takeoff on?`, [
      ...lv.choose.slice(0, 6).map((l, i) => ({ key: String(i), label: `${l.name} (${l.rooms} ${l.rooms === 1 ? 'room' : 'rooms'})`, primary: i === 0 })), { key: 'cancel', label: 'Cancel' }]);
    if (key === 'cancel') return null;
    lv = { level: lv.choose[Number(key)] };
  }
  const matrix = modelMatrix(b.origin, tws.models.placement());
  const got = roomsForTakeoff(b, lv.level.id, { matrix, extent: tws.extentBox?.() || null });
  if (!got.rooms.length) {
    const why = got.left.far ? `${lv.level.name}: every room is beyond the takeoff's plan (Model Placement… lines the building up with it)` : `${lv.level.name} has no rooms with a number`;
    say(why, 'warn', 5000);
    return { error: why };
  }
  tws.buildingBase = app.buildingLive?.logKey?.() ?? null;   // what the rooms were taken from: a later change asks for them again
  const r = tws.mod.apply('Use rooms from the building', (j) => setBuildingRooms(j, got.rooms));
  if (!r) {
    if (tws.mod.lastNoop) { const w = 'The takeoff has these rooms already'; return { level: lv.level.name, total: got.rooms.length, matched: got.rooms.length, added: 0, words: w }; }
    return { error: tws.mod.lastWhy || 'The rooms could not be used' };
  }
  const words = mergeWords({ total: got.rooms.length, matched: r.matched, added: r.added, left: got.left, assumed: got.assumed, levelName: lv.level.name });
  say(words, 'ok', 6000);
  return { level: lv.level.name, total: got.rooms.length, matched: r.matched, added: r.added, left_out_far: got.left.far, left_out_no_number: got.left.noNumber, no_ceiling: got.assumed, words };
}
