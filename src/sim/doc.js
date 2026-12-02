// SIMULATION's studies as the design keeps them (doc.data.simulation): plain changes made inside one app.editState
// (one undo step each). Pure: no DOM, no kernel. The study's shape is src/sim/study.js's header.
//
//   simData(data) -> {studies, active}            (made the first time)
//   activeStudy(data) -> study | null              newStudy(data, name?, {type, kind}) -> study (made active)
//   nextStudyName(studies) -> 'Frame study N'      setActive(data, id), renameStudy(data, id, name), deleteStudy(data, id)
//   addSupport(study, {at, kind, dir}) -> support  addLoad(study, load) -> load
//   setEnd(study, member, end)                     ('a' | 'b' | 'both' | null: no longer pinned)
//   setGrade(study, bodyId, key | null)            removeItem(study, id) -> 'support' | 'load' | null
//   sameSpot(p, q, tol)                            a joint's position, as the study keeps it

import { studyFields, nameFor } from './solidStudy.js';

let seq = 0;
const newId = (k) => `${k}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const STUDY_KINDS = Object.freeze({ fixed: 'Fixed', pinned: 'Pinned', roller: 'Roller' });

export function simData(data) {
  if (!data.simulation || typeof data.simulation !== 'object') data.simulation = { studies: [], active: null };
  const s = data.simulation;
  if (!Array.isArray(s.studies)) s.studies = [];
  return s;
}

/** The study SIMULATION shows: the active one, else the first; null when the design has none. */
export function activeStudy(data) {
  const s = data?.simulation;
  if (!s?.studies?.length) return null;
  return s.studies.find((x) => x.id === s.active) || s.studies[0];
}

/** "Frame study 1", "Frame study 2"... the first number no study of the design has. */
export function nextStudyName(studies) {
  const used = new Set((studies || []).map((s) => s.name));
  for (let n = 1; ; n++) if (!used.has(`Frame study ${n}`)) return `Frame study ${n}`;
}

export function newStudy(data, name = null, { type = 'static', kind = 'frame' } = {}) {
  const s = simData(data);
  // (c117s) a study's type (Static Stress, Modal Frequencies, ...) and what it studies (the frame's members or solid bodies)
  const study = { id: newId('study'), name: name || (type === 'static' && kind !== 'solid' ? nextStudyName(s.studies) : nameFor(s.studies, type, kind)), ...studyFields(type, kind) };
  s.studies.push(study);
  s.active = study.id;
  return study;
}

export function setActive(data, id) {
  const s = simData(data);
  if (s.studies.some((x) => x.id === id)) s.active = id;
}

export function renameStudy(data, id, name) {
  const st = simData(data).studies.find((x) => x.id === id);
  if (st && name) st.name = String(name);
}

export function deleteStudy(data, id) {
  const s = simData(data);
  const k = s.studies.findIndex((x) => x.id === id);
  if (k < 0) return;
  s.studies.splice(k, 1);
  if (s.active === id) s.active = s.studies[Math.min(k, s.studies.length - 1)]?.id ?? null;
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;
const pt = (p) => [round6(+p[0]), round6(+p[1]), round6(+p[2])];

/** Two spots are the same joint when they are within tol (inches). */
export const sameSpot = (p, q, tol = 0.05) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= tol;

/** A support at a joint: one a joint (a new one replaces what held it before). */
export function addSupport(study, { at, kind = 'fixed', dir = null }) {
  if (!STUDY_KINDS[kind]) throw new Error(`A support is fixed, pinned or roller, not "${kind}"`);
  study.supports = (study.supports || []).filter((s) => !sameSpot(s.at, at));
  const s = { id: newId('sup'), at: pt(at), kind, ...(kind === 'roller' ? { dir: pt(dir || [0, 0, 1]) } : {}) };
  study.supports.push(s);
  return s;
}

/** A load: {kind: 'force', at, F, M?} on a joint, {kind: 'point', member, t, F} along a member, {kind: 'line', members, w}. */
export function addLoad(study, load) {
  const ld = { id: newId('load'), ...load };
  if (ld.at) ld.at = pt(ld.at);
  if (ld.F) ld.F = pt(ld.F);
  if (ld.M) ld.M = pt(ld.M);
  if (ld.w) ld.w = ld.w.map((v) => +v);
  if (ld.t !== undefined) ld.t = Math.min(1, Math.max(0, round6(+ld.t)));
  (study.loads ||= []).push(ld);
  return ld;
}

/** A member's pinned ends: 'a', 'b' or 'both'; null takes the pins off. Pinning the other end of one pinned at one makes both. */
export function setEnd(study, member, end) {
  const had = (study.ends || []).find((e) => e.member === member);
  const rest = (study.ends || []).filter((e) => e.member !== member);
  if (!end) { study.ends = rest; return; }
  study.ends = [...rest, { member, end: had && had.end !== end ? 'both' : end }];
}

/** A member's own grade for the study (null: back to its material's or its family's). */
export function setGrade(study, bodyId, key) {
  study.grades ||= {};
  if (key) study.grades[bodyId] = key; else delete study.grades[bodyId];
}

/** Take a support or a load out of the study by its id: what it was, or null. */
export function removeItem(study, id) {
  const s = (study.supports || []).findIndex((x) => x.id === id);
  if (s >= 0) { study.supports.splice(s, 1); return 'support'; }
  const l = (study.loads || []).findIndex((x) => x.id === id);
  if (l >= 0) { study.loads.splice(l, 1); return 'load'; }
  return null;
}
