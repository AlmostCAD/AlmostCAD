// GENERATIVE DESIGN's link to the design and to the solver: a study made into one solve job per material and
// manufacturing method (the bodies' surfaces from the kernel at the marker, the load cases' faces found again, the
// materials in solver units), the jobs run in the sim worker (dist/sim-worker.js) two at a time with each step's shape
// heard as it comes, and the finished outcomes packed for the design (a document asset each, deflated when the page
// can). Where there is no Worker (Node, the tests) the jobs run in this thread one after another.
import { gradeRow, solverMaterial } from '../sim/solidRun.js';
import { DIR_VEC } from '../sim/solidStudy.js';
import { bodyName } from '../fab/run.js';
import { runGenerativeJob } from '../sim/topo/generative.js';
import { combos, newId } from './study.js';

export class GenerateCancelled extends Error { constructor() { super('Generate cancelled'); this.name = 'GenerateCancelled'; } }
const AXIS_VEC = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };

/** The bodies a study takes (those still in the design): {preserve, obstacles, start}. */
export function studyBodies(app, st) {
  const has = (id) => app.vp.bodies.has(id);
  return { preserve: (st.preserve || []).filter(has), obstacles: (st.obstacles || []).filter(has), start: st.start && has(st.start) ? st.start : null };
}

/** A load case item in the job's words (faces as {body, face}). */
function itemJob(it, faces) {
  if (it.kind === 'pressure') return { kind: 'pressure', faces, psi: it.psi };
  if (it.kind === 'moment') return { kind: 'moment', faces, M: (AXIS_VEC[it.axis] || AXIS_VEC['+z']).map((v) => v * it.inlb) };
  if (it.dir === 'normal') return { kind: 'force', faces, normal: it.lb };
  return { kind: 'force', faces, F: (DIR_VEC[it.dir] || DIR_VEC.down).map((v) => v * it.lb) };
}

/**
 * The jobs of a study: {jobs: [{key, material, method, job}], lost}. The bodies' surfaces are asked once and shared.
 * Throws with words a person can act on.
 */
export async function buildGenJobs(app, st, { only = null } = {}) {
  const B = studyBodies(app, st);
  if (!B.preserve.length && !B.start) throw new Error('Add Preserve Geometry: the bodies the outcome must keep');
  const all = [...B.preserve, ...B.obstacles, ...(B.start ? [B.start] : [])];
  const role = new Map([...B.preserve.map((id) => [id, 'preserve']), ...B.obstacles.map((id) => [id, 'obstacle']), ...(B.start ? [[B.start, 'start']] : [])]);
  const res = await app.kernel.call('display', { index: app.doc.marker - 1, ids: all, quality: 1.5 });
  const byId = new Map((res.bodies || []).map((b) => [b.id, b]));
  const index = new Map(all.map((id, k) => [id, k]));
  const bodies = all.map((id) => {
    const b = byId.get(id);
    if (!b?.mesh) throw new Error(`${bodyName(app, id)} has no surface to mesh${b?.error ? `: ${b.error}` : ''}`);
    return { id, name: bodyName(app, id), positions: b.mesh.positions, indices: b.mesh.indices, faceRanges: b.mesh.faceRanges, faceTypes: b.mesh.faceTypes, role: role.get(id) };
  });
  // every face of every load case, found in one call
  const want = [];
  for (const cs of st.cases || []) for (const it of [...(cs.supports || []), ...(cs.loads || [])]) for (const r of it.faces || []) want.push(r);
  let found = [];
  if (want.length) { try { found = await app.kernel.call('resolveRefs', { index: app.doc.marker - 1, refs: want.map((r) => ({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) })) }); } catch { found = want.map(() => null); } }
  const at = new Map(want.map((r, k) => [r, found[k]]));
  let lost = 0;
  const facesOf = (it, what) => {
    const out = (it.faces || []).map((r) => { const f = at.get(r); if (!f || !index.has(f.bodyId)) { lost++; return null; } return { body: index.get(f.bodyId), face: f.i }; }).filter(Boolean);
    if (!out.length) throw new Error(`${what}: its faces are gone or not on the preserve geometry (edit it and pick them again)`);
    return out;
  };
  const cases = (st.cases || []).map((cs) => ({
    name: cs.name, gravity: !!cs.gravity,
    supports: (cs.supports || []).map((s) => ({ kind: s.kind, faces: facesOf(s, `${cs.name}: a constraint`), radial: s.radial !== false, axial: s.axial !== false, tangential: !!s.tangential })),
    loads: (cs.loads || []).map((l) => itemJob(l, facesOf(l, `${cs.name}: a load`))),
  }));
  const sym = [];
  for (const s of st.symmetry || []) {
    let fr = null;
    try { fr = (await app.kernel.call('frame', { index: app.doc.marker, plane: s.plane }))?.frame; } catch { fr = null; }
    if (fr) sym.push({ point: fr.o, normal: fr.n }); else lost++;
  }
  const jobs = [];
  for (const { material, method } of combos(st)) {
    const key = `${material}|${method.id}`;
    if (only && !only.includes(key)) continue;
    const row = gradeRow(material);
    if (!row) throw new Error(`Study Materials: "${material}" is not a material of the list`);
    const mat = solverMaterial(row);
    jobs.push({
      key, material, method,
      job: {
        type: 'generative', bodies, material: mat, cases, objective: { ...st.objective }, disp: st.disp > 0 ? st.disp : null,
        method: { ...method }, symmetry: sym, obstacleOffset: st.offset || 0, resolution: st.resolution || 'medium', iterations: st.iterations || 40,
      },
    });
  }
  return { jobs, lost, bodyIds: all };
}

const hasWorker = () => typeof Worker !== 'undefined' && typeof document !== 'undefined';

/** One job in a worker (or here): -> its outcome. onProgress(stage, share, it); onIteration(it, density, step). */
export function runGenJob(job, { onProgress, onIteration, signal } = {}) {
  if (!hasWorker()) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(new GenerateCancelled()); return; }
      try { resolve(runGenerativeJob(job, { onProgress: (s, x, d) => onProgress?.(s, x, d?.it), onIteration: (it, q, st, lite) => onIteration?.(it, q, st, lite ? { ...lite } : null) })); } catch (e) { reject(e); }
    });
  }
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('sim-worker.js', document.baseURI), { type: 'module' }); } catch (e) { reject(new Error(`The solver could not start: ${e.message || e}`)); return; }
    const done = (fn, v) => { signal?.removeEventListener?.('abort', onAbort); w.terminate(); fn(v); };
    const onAbort = () => done(reject, new GenerateCancelled());
    if (signal?.aborted) { w.terminate(); reject(new GenerateCancelled()); return; }
    signal?.addEventListener?.('abort', onAbort);
    w.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'progress') { try { onProgress?.(m.stage, m.share, m.it); } catch { /* the view's own trouble */ } return; }
      if (m.type === 'iteration') { try { onIteration?.(m.it, m.density, m.step, m.lite); } catch { /* the view's own trouble */ } return; }
      if (m.type === 'done') done(resolve, m.result);
      else done(reject, new Error(m.error || 'The run stopped'));
    };
    w.onerror = (e) => done(reject, new Error(e.message || 'The solver stopped'));
    w.postMessage({ job });
  });
}

/**
 * Run the jobs two at a time (each in its own worker): onRun(key, state) as each starts, steps and ends
 * ({status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled', stage, share, it, outcome, error}). Resolves with
 * the finished outcomes (cancelled or failed ones left out) when every job has ended.
 */
export async function runQueue(list, { onRun, onIteration, signal, parallel = 2 } = {}) {
  const out = [];
  for (const j of list) onRun?.(j.key, { status: 'queued' });
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const j = list[next++];
      if (signal?.aborted) { onRun?.(j.key, { status: 'cancelled' }); continue; }
      onRun?.(j.key, { status: 'running', stage: 'Starting', share: 0 });
      const t0 = Date.now();
      try {
        const o = await runGenJob(j.job, {
          signal,
          onProgress: (stage, share, it) => onRun?.(j.key, { status: 'running', stage, share, it }),
          onIteration: (it, density, step, lite) => onIteration?.(j.key, it, density, step, lite),
        });
        o.key = j.key; o.materialKey = j.material; o.methodId = j.method.id; o.wall = (Date.now() - t0) / 1000;
        out.push(o);
        onRun?.(j.key, { status: 'done', outcome: o });
      } catch (e) {
        if (e instanceof GenerateCancelled || signal?.aborted) onRun?.(j.key, { status: 'cancelled' });
        else onRun?.(j.key, { status: 'failed', error: e.message || String(e) });
      }
    }
  };
  const n = hasWorker() ? Math.max(1, Math.min(parallel, list.length)) : 1;
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

// ------------------------------------------------------------------ the outcome kept in the design
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const t = atob(s); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const TYPES = { f32: Float32Array, u32: Uint32Array, u8: Uint8Array };
const packArr = (a) => ({ t: a instanceof Float32Array ? 'f32' : a instanceof Uint32Array ? 'u32' : 'u8', b: b64(bytesOf(a)) });
const unpackArr = (p) => { const u = unb64(p.b); const T = TYPES[p.t]; return new T(u.buffer, 0, u.byteLength / T.BYTES_PER_ELEMENT); };

async function deflate(text) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(cs).arrayBuffer());
}
async function inflate(u8) {
  const ds = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(ds).text();
}

/** An outcome as the text the design keeps (an asset). */
export async function packOutcome(o) {
  const body = {
    v: 1, numbers: o.numbers, check: o.check, checkError: o.checkError || null, method: o.method, material: o.material, profile: o.profile,
    history: o.history, size: o.size, elements: o.elements, iterations: o.iterations, converged: o.converged, seconds: o.seconds, target: o.target,
    designMass: o.designMass, objective: o.objective, disp: o.disp,
    surface: { positions: packArr(o.surface.positions), indices: packArr(o.surface.indices) },
    density: packArr(o.density), snapshots: (o.snapshots || []).map(packArr),
    lite: Object.fromEntries(Object.entries(o.lite || {}).map(([k, v]) => [k, packArr(v)])),
  };
  const json = JSON.stringify(body);
  const z = await deflate(json);
  return z ? `gz:${b64(z)}` : json;
}
/** The text back as an outcome. */
export async function unpackOutcome(text) {
  const json = text.startsWith('gz:') ? await inflate(unb64(text.slice(3))) : text;
  const b = JSON.parse(json);
  return {
    ...b, ok: true, surface: { positions: unpackArr(b.surface.positions), indices: unpackArr(b.surface.indices) },
    density: unpackArr(b.density), snapshots: (b.snapshots || []).map(unpackArr),
    lite: Object.fromEntries(Object.entries(b.lite || {}).map(([k, v]) => [k, unpackArr(v)])),
  };
}

/** The study's record of a finished outcome (small: the numbers; the shape is in its asset). */
export function outcomeRecord(o, asset, method) {
  return {
    id: newId('go'), material: o.materialKey, method: method.id, kind: method.kind, numbers: { ...o.numbers, perCase: undefined },
    check: o.check, checked: !o.checkError && !o.failed, iterations: o.iterations, converged: o.converged, seconds: Math.round((o.wall ?? o.seconds) * 10) / 10,
    asset, made: new Date().toISOString(), name: null,
  };
}
