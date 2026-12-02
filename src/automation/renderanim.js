// The AI-control tools for RENDER's lights and final renders and for ANIMATION (0.113.0): scene_light, render_to_file,
// storyboard and publish_video (a Decal is add_feature "decal"). Methods of the Automation class (api.js assigns them);
// every change goes through the same calls the dialogs make (one undo step each), and a refusal says what to fix.
import { AutomationError, checkPath } from './paths.js';
import { host } from '../io/host.js';
import { LIGHT_KINDS, intensityUnit, kelvinToHex, lightHex } from '../render/lights.js';
import { planJob, RENDER_SIZES, RENDER_QUALITIES } from '../render/renderJobs.js';
import { actionLabel, duration, clockText } from '../anim/storyboard.js';
import { VIEWS, turnTo } from '../view/capture.js';
import { VIDEO_SIZES, VIDEO_RATES, publishVideo, videoPlan, sourceSeconds } from '../anim/video.js';

const fail = (msg) => { throw new AutomationError(msg); };
const r3 = (v) => Math.round(v * 1000) / 1000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function lengthOf(app, v, what) {
  if (typeof v === 'number') { if (!Number.isFinite(v)) fail(`${what}: a length`); return v; }
  try { const x = app.doc.evalExpr(String(v), 'length'); if (Number.isFinite(x)) return x; } catch { /* below */ }
  return fail(`${what}: "${v}" is not a length`);
}
function pointOf(app, v, what) {
  if (!Array.isArray(v) || v.length !== 3) fail(`${what}: [x, y, z] (inches, or lengths with units)`);
  return v.map((x, i) => lengthOf(app, x, `${what}[${i}]`));
}

/** A light in words. */
function lightOut(app, l) {
  return {
    id: l.id, name: l.name, kind: l.kind, on: l.on, at: l.at.map(r3), ...(l.kind !== 'point' ? { aim: l.aim.map(r3) } : {}),
    color: l.colorMode === 'kelvin' ? `${l.kelvin} K (${kelvinToHex(l.kelvin)})` : l.color, intensity: `${Math.round(l.intensity)} ${intensityUnit(l.kind)}`,
    ...(l.kind === 'spot' ? { cone_angle_deg: l.angle, falloff: l.falloff } : {}),
    ...(l.kind === 'area' ? { width: app.fmtLen(l.width), height: app.fmtLen(l.height) } : {}),
    shines: lightHex(l),
  };
}

export const RENDER_ANIM_METHODS = {
  // ------------------------------------------------------------------ scene_light
  async scene_light(o = {}) {
    const app = this.app;
    const L = app.lights;
    if (!L) fail('The RENDER workspace is not loaded');
    const action = o.action || 'list';
    if (!['list', 'add', 'edit', 'delete'].includes(action)) fail('action: list, add, edit or delete');
    if (action === 'list') return { lights: L.list().map((l) => lightOut(app, l)), note: 'Lights shine in the realistic look (RENDER, or Display Settings Quality) and in renders; in_canvas_render and render_to_file show them.' };
    await this.prepare({ design: 'model' });
    const patch = {};
    if (o.kind !== undefined) { if (!LIGHT_KINDS.includes(o.kind)) fail(`kind: ${LIGHT_KINDS.join(', ')}`); patch.kind = o.kind; }
    if (o.name !== undefined) patch.name = String(o.name);
    if (o.at !== undefined) patch.at = pointOf(app, o.at, 'at');
    if (o.aim !== undefined) patch.aim = pointOf(app, o.aim, 'aim');
    if (o.color !== undefined) { if (!/^#[0-9a-f]{6}$/i.test(String(o.color))) fail('color: "#rrggbb"'); patch.color = String(o.color).toLowerCase(); patch.colorMode = 'color'; }
    if (o.kelvin !== undefined) { if (!(o.kelvin >= 1000 && o.kelvin <= 12000)) fail('kelvin: 1000 to 12000'); patch.kelvin = o.kelvin; patch.colorMode = 'kelvin'; }
    if (o.intensity !== undefined) { if (!(typeof o.intensity === 'number' && o.intensity >= 0)) fail('intensity: lumens (lux for a directional light), 0 or more'); patch.intensity = o.intensity; }
    if (o.cone_angle_deg !== undefined) { if (!(o.cone_angle_deg >= 1 && o.cone_angle_deg <= 170)) fail('cone_angle_deg: 1 to 170'); patch.angle = o.cone_angle_deg; }
    if (o.falloff !== undefined) { if (!(o.falloff >= 0 && o.falloff <= 1)) fail('falloff: 0 (hard edge) to 1'); patch.falloff = o.falloff; }
    if (o.width !== undefined) patch.width = lengthOf(app, o.width, 'width');
    if (o.height !== undefined) patch.height = lengthOf(app, o.height, 'height');
    if (o.on !== undefined) { if (typeof o.on !== 'boolean') fail('on: true or false'); patch.on = o.on; }
    try {
      if (action === 'add') {
        if (!patch.kind) fail(`kind: ${LIGHT_KINDS.join(', ')}`);
        // 0.115.0 fix: a directional light shines one way wherever it stands: no `at` needed (it stands 48" over its aim)
        if (!patch.at && patch.kind === 'directional') { const a = patch.aim || [0, 0, 0]; patch.at = [a[0], a[1], a[2] + 48]; if (!patch.aim) patch.aim = a; }
        if (!patch.at) fail('at: where the light is, [x, y, z]');
        const l = L.add(patch.kind, patch);
        return { added: lightOut(app, l) };
      }
      const l = L.find(o.light);
      if (!l) fail(`light: no light "${o.light ?? ''}" (lights: ${L.list().map((x) => x.name).join(', ') || 'none'})`);
      if (action === 'delete') { L.remove(l.id); return { deleted: l.name }; }
      return { edited: lightOut(app, L.update(l.id, patch)) };
    } catch (e) { if (e instanceof AutomationError) throw e; fail(e.message); }
    return null;
  },

  // ------------------------------------------------------------------ render_to_file
  async render_to_file(o = {}) {
    const app = this.app;
    const q = app.renderQueue;
    if (!q) fail('The RENDER workspace is not loaded');
    const action = o.action || 'list';
    const acts = ['start', 'status', 'cancel', 'list', 'save', 'delete', 'clear'];
    if (!acts.includes(action)) fail(`action: ${acts.join(', ')}`);
    const jobOut = (j) => ({ id: j.id, name: j.name, state: j.state, size: `${j.plan.w} x ${j.plan.h}`, samples: Math.min(j.samples, j.max), of: j.max, seconds: Math.round(j.elapsed || 0), ...(j.problem ? { problem: j.problem } : {}) });
    const galleryOut = () => q.gallery().map((r) => ({ id: r.id, name: r.name, size: `${r.w} x ${r.h}`, format: r.format, samples: r.samples, seconds: r.seconds, denoised: r.denoised, made: r.at }));
    if (action === 'list' || action === 'status') {
      if (action === 'status' && o.wait) {
        const t0 = Date.now();
        while (q.active().length && Date.now() - t0 < Math.min(600, Number(o.wait_seconds) || 120) * 1000) await wait(250);
      }
      return { queue: q.jobs.map(jobOut), gallery: galleryOut() };
    }
    if (action === 'clear') { q.clearFinished(); return { queue: q.jobs.map(jobOut) }; }
    if (action === 'cancel') { try { return { cancelled: jobOut(q.cancel(o.render)) }; } catch (e) { fail(e.message); } }
    if (action === 'delete') { try { const r = q.deleteRender(o.render); return { deleted: r.name, gallery: galleryOut() }; } catch (e) { fail(e.message); } }
    if (action === 'save') {
      const file = checkPath(o.path, ['.png', '.jpg', '.jpeg']);
      let p;
      try { p = q.galleryPicture(o.render); } catch (e) { fail(e.message); }
      const want = /\.jpe?g$/i.test(file) ? 'jpg' : 'png';
      if (want !== p.record.format) fail(`path: ${p.record.name} is a ${p.record.format.toUpperCase()}: save it as .${p.record.format}`);
      const w = await host.writeFile({ path: file, data: p.bytes, overwrite: !!o.overwrite });
      return { written: w.path, bytes: w.size ?? p.bytes.length, size: `${p.record.w} x ${p.record.h}` };
    }
    // start: the scene as RENDER shows it now
    let plan;
    try {
      plan = planJob({ size: o.size || (o.width || o.height ? 'custom' : '1080p'), width: o.width, height: o.height, stop: o.minutes ? 'time' : 'quality', quality: o.samples ? 'custom' : o.quality, samples: o.samples, minutes: o.minutes, format: o.format, denoise: o.denoise });
    } catch (e) { fail(e.message); }
    await this.prepare({ design: false });
    if (app.workspace !== 'render') await app.setWorkspace('render');
    let job;
    try { job = await q.add(plan, { name: o.name || null }); } catch (e) { fail(e.message || String(e)); } // (0.118.0) no GPU: refused now
    if (o.wait) {
      const t0 = Date.now();
      while (!['done', 'cancelled', 'failed'].includes(job.state) && Date.now() - t0 < Math.min(600, Number(o.wait_seconds) || 120) * 1000) await wait(250);
    }
    if (job.state === 'failed') fail(job.problem || 'The render could not finish');
    return { render: jobOut(job), note: job.state === 'done' ? `${job.name} is in the Render Gallery: action "save" writes it to a file` : 'It renders while you work: status (wait: true) says when it is done' };
  },

  // ------------------------------------------------------------------ storyboard
  async storyboard(o = {}) {
    const app = this.app;
    const ws = app.animWs;
    if (!ws) fail('The ANIMATION workspace is not loaded');
    const action = o.action || 'state';
    const acts = ['state', 'open', 'close', 'new', 'switch', 'rename', 'delete', 'add_action', 'edit_action', 'delete_action', 'set_time', 'play'];
    if (!acts.includes(action)) fail(`action: ${acts.join(', ')}`);
    const nameOf = (t) => ws.nameOf(t);
    const sbOut = (sb) => sb && {
      id: sb.id, name: sb.name, seconds: duration(sb),
      actions: sb.actions.map((a) => ({ id: a.id, kind: a.kind, words: actionLabel(a, nameOf), start: a.start, duration: a.dur, ...(a.targets.length ? { targets: a.targets.map(nameOf) } : {}) })),
    };
    const state = () => ({ workspace: app.workspace, storyboards: ws.data().storyboards.map((s) => ({ id: s.id, name: s.name, seconds: duration(s) })), current: sbOut(ws.current()), time: ws.t });
    if (action === 'state') return state();
    if (action === 'close') { if (app.workspace === 'animation') await app.setWorkspace('design'); return state(); }
    await this.prepare({ design: false });
    if (app.workspace !== 'animation') await app.setWorkspace('animation');
    const sbOf = () => {
      if (o.storyboard === undefined) return ws.current();
      const s = ws.find(o.storyboard);
      if (!s) fail(`storyboard: no storyboard "${o.storyboard}" (${ws.data().storyboards.map((x) => x.name).join(', ') || 'none yet'})`);
      return s;
    };
    try {
      if (action === 'open') return state();
      if (action === 'new') { ws.newStoryboard(o.name || null); return state(); }
      if (action === 'switch') { ws.setCurrent(sbOf().id); return state(); }
      if (action === 'rename') { ws.renameStoryboard(sbOf().id, o.name); return state(); }
      if (action === 'delete') { ws.deleteStoryboard(sbOf().id); return state(); }
      if (o.storyboard !== undefined) { const s = sbOf(); if (s.id !== ws.current()?.id) ws.setCurrent(s.id); }
      if (action === 'set_time') { if (!(o.time >= 0)) fail('time: seconds, 0 or more'); ws.setTime(o.time); return state(); }
      if (action === 'play') { ws.setTime(0); const d = ws.duration(); if (!(d > 0)) fail('The storyboard has nothing to play yet'); ws.setTime(d); return { ...state(), note: 'It shows its end: the canvas played it to the end' }; }
      if (action === 'delete_action') { if (!ws.current()?.actions.some((a) => a.id === o.action_id)) fail(`action_id: no action "${o.action_id}" (state lists them)`); ws.deleteAction(o.action_id); return state(); }
      const targets = () => [].concat(o.targets ?? []).map((x) => {
        try { const c = app.findComp(x); if (c) return { kind: 'comp', id: c }; } catch { /* a body then */ }
        const b = [...app.vp.bodies.values()].find((v) => v.id === x || (app.doc.bodyState?.(v.id)?.name || v.name || '').toLowerCase() === String(x).toLowerCase());
        if (!b) fail(`targets: no component or body "${x}"`);
        return { kind: 'body', id: b.id };
      });
      const fields = {};
      if (o.start !== undefined) { if (!(o.start >= 0)) fail('start: seconds, 0 or more'); fields.start = o.start; }
      if (o.duration !== undefined) { if (!(o.duration >= 0)) fail('duration: seconds, 0 or more'); fields.dur = o.duration; }
      if (o.targets !== undefined) fields.targets = targets();
      if (o.move !== undefined) fields.move = pointOf(app, o.move, 'move');
      if (o.axis !== undefined) { const ax = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[String(o.axis).toUpperCase()]; if (!ax) fail('axis: X, Y or Z'); fields.axis = ax; }
      if (o.angle_deg !== undefined) { if (!Number.isFinite(o.angle_deg)) fail('angle_deg: degrees'); fields.deg = o.angle_deg; }
      if (o.opacity !== undefined) { if (!(o.opacity >= 0 && o.opacity <= 1)) fail('opacity: 0 (gone) to 1 (solid)'); fields.to = o.opacity; }
      if (o.view !== undefined) {
        if (!Object.hasOwn(VIEWS, o.view) && o.view !== 'current') fail(`view: current or one of ${Object.keys(VIEWS).join(', ')}`);
        if (o.view !== 'current') { turnTo(app.vp.nav, o.view); app.vp.fitAll(); }
        fields.cam = ws.viewNow();
      }
      if (action === 'edit_action') {
        if (!ws.current()?.actions.some((a) => a.id === o.action_id)) fail(`action_id: no action "${o.action_id}" (state lists them)`);
        ws.editAction(o.action_id, fields);
        return state();
      }
      const kinds = { view: ['view'], transform: ['transform'], explode_one: ['explode', { level: 'one' }], explode_all: ['explode', { level: 'all' }], collapse: ['collapse'], show: ['visibility', { show: true }], hide: ['visibility', { show: false }], opacity: ['opacity'] };
      const k = kinds[o.kind];
      if (!k) fail(`kind: ${Object.keys(kinds).join(', ')}`);
      if (['transform', 'visibility', 'opacity'].includes(k[0]) && !fields.targets?.length) fail('targets: the components or bodies it acts on (names)');
      if (k[0] === 'transform' && !fields.move && !fields.deg) fail('move [dx, dy, dz] and / or angle_deg (about axis X, Y or Z)');
      const a = ws.addAction(k[0], { ...fields, ...(k[1] || {}) });
      ws.setTime(a.start + a.dur, { camera: false });
      return { added: { id: a.id, words: actionLabel(a, nameOf), start: a.start, duration: a.dur }, ...state() };
    } catch (e) { if (e instanceof AutomationError) throw e; fail(e.message); }
    return null;
  },

  // ------------------------------------------------------------------ publish_video
  async publish_video(o = {}) {
    const app = this.app;
    const file = checkPath(o.path, o.format === 'gif' ? ['.gif'] : ['.mp4']);
    const source = o.source || 'storyboard';
    if (!['storyboard', 'study', 'turntable'].includes(source)) fail('source: storyboard, study or turntable');
    const size = o.size || '1080p', fps = o.fps || 30, format = o.format === 'gif' ? 'gif' : 'mp4';
    if (!VIDEO_SIZES.some((s) => s.id === size)) fail(`size: ${VIDEO_SIZES.map((s) => s.id).join(', ')}`);
    if (!VIDEO_RATES.includes(fps)) fail(`fps: ${VIDEO_RATES.join(', ')}`);
    // 0.115.0 fix: what would stop the file being written is said before the video is made (it was found after minutes
    // of frames, and written to the console as a fault)
    if (!o.overwrite && await host.fileExists(file)) fail(`${file} exists: pass overwrite: true to save over it`);
    await this.prepare({ design: false });
    const opts = { source, storyboard: o.storyboard ?? null, study: o.study ?? null, seconds: o.seconds, size, fps, format, background: o.background === 'white' ? 'white' : 'screen' };
    if (source === 'storyboard' && o.storyboard !== undefined && !app.animWs.find(o.storyboard)) fail(`storyboard: no storyboard "${o.storyboard}"`);
    if (source === 'study' && o.study !== undefined && !app.motion.get(o.study)) fail(`study: no motion study "${o.study}"`);
    try { videoPlan({ size, fps, seconds: sourceSeconds(app, opts), format }); } catch (e) { fail(e.message); }
    let res;
    try { res = await publishVideo(app, opts); } catch (e) { fail(`The video could not be made: ${e.message || e}`); }
    let w;
    try { w = await host.writeFile({ path: file, data: res.bytes, overwrite: !!o.overwrite }); } catch (e) { fail(`The video was made but not written: ${e.message || e}`); }
    return { written: w.path, bytes: w.size ?? res.bytes.length, format: res.format, size: `${res.width} x ${res.height}`, frames: res.frames, seconds: res.seconds, fps: res.fps, length: clockText(res.seconds), ...(res.fpsAsked ? { note: `A GIF plays at most ${res.fps} frames a second (each frame is 2 hundredths of a second at the least): made at ${res.fps}, not ${res.fpsAsked}. An MP4 keeps ${res.fpsAsked}` } : {}) };
  },
};

/** The tools' words for their logs. */
export function renderAnimSummary(name, o = {}) {
  if (name === 'scene_light') return `${o.action || 'list'}${o.kind ? ` ${o.kind}` : ''}${o.light ? ` ${o.light}` : ''}`;
  if (name === 'render_to_file') return `${o.action || 'list'}${o.size ? ` ${o.size}` : ''}`;
  if (name === 'storyboard') return `${o.action || 'state'}${o.kind ? ` ${o.kind}` : ''}`;
  if (name === 'publish_video') return `${o.source || 'storyboard'} → ${String(o.path || '').split(/[\\/]/).pop()}`;
  return '';
}
export { RENDER_SIZES, RENDER_QUALITIES };
