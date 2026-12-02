// Build steps out of JDCAD (Stage 13b): the build sheets (11 x 17 PDF, buildSheets.js) and the web page with the 3D
// model (buildPage.js + buildview/viewer.js). Both are made from what the BUILD STEPS panel plays: the steps (made from
// the exploded view first when the design has none — one undo step), the parts each step puts on, counted like the
// bill of materials, and the notes. Bodies hidden in the browser are left out of both.
//
//   buildContents(app)              -> {steps, parts, bom, made}   (made: the steps were made just now)
//   buildSheetsJobFor(app, {view})  -> {job (host.printPdf options), made, steps}   pictures taken off the viewport
//   buildPageFor(app, {view})       -> {html, made, steps, bytes}
//   exportBuildSheets(app) / exportBuildPage(app)    the panel's and the EXPORT menu's buttons: save where asked, say so
// view: 'current' (the way the model is turned now, the default) or a standard view (iso, front, top...).
import * as THREE from 'three';
import { host } from '../io/host.js';
import { toast } from '../ui/dom.js';
import { ICONS } from '../ui/icons.js';
import { COLORS, bodyColor } from '../view/viewport.js';
import { VIEWS, capturePicture, fitPoints, shownCorners, turnTo, ONLY_BODIES } from '../view/capture.js';
import { stepState } from './steps.js';
import { bomFor } from './build.js';
import { buildSheetsJob, PICTURE } from './buildSheets.js';
import { displayColor } from '../render/appearanceLayers.js';
import { packModel, buildPageHTML, faceRuns } from './buildPage.js';

/* global __JDCAD_BUILD_VIEWER__ */
const VIEWER_JS = typeof __JDCAD_BUILD_VIEWER__ === 'string' ? __JDCAD_BUILD_VIEWER__ : ''; // build.mjs puts it in

export const MADE_NOTE = 'Build steps made from the exploded view — open Build Steps to change them (Undo takes them out)';

/** A reason the steps cannot go out that is not a failure (nothing modeled, everything hidden): said as a note. */
export class BuildNote extends Error {}

const hex = (c) => `#${(c >>> 0).toString(16).padStart(6, '0')}`;
const isMoved = (o) => !!(o && (o[0] || o[1] || o[2]));
const nextTask = () => new Promise((r) => setTimeout(r, 0));

/** Wait until no rebuild is running or queued (the pictures and meshes are of the finished model). */
async function settle(app) {
  const r = app.regen;
  for (let i = 0; i < 400 && r && (r.running || r.queued); i++) await (r.running || new Promise((res) => setTimeout(res, 10)));
}

/** The steps, the parts each puts on and the bill of materials of the bodies in them. */
export async function buildContents(app) {
  await settle(app);
  const b = app.build;
  let made = false;
  if (!b.has()) {
    if (!b.make()) throw new BuildNote('Nothing to put in steps yet — model some parts first');
    made = true;
  }
  const steps = b.steps();
  if (!steps.length) throw new BuildNote('Every body in the build steps is hidden — show them to put out the steps');
  const all = await b.bomData({ fresh: true }); // counted now, on the model as it is
  const parts = [];
  for (let i = 0; i < steps.length; i++) parts.push(await b.parts(i, steps));
  return { steps, parts, bom: bomFor(all, new Set(steps.flatMap((s) => s.bodies))), made };
}

/**
 * The pictures of the build sheets, taken off the viewport: the cover (everything pulled apart) and one per step (the
 * steps before it in place, its own parts orange and pulled out, the later steps not on yet). The screen stays as it was.
 */
export async function stepPictures(app, steps, { view = 'current' } = {}) {
  const vp = app.vp, ex = app.exploder;
  const st = ex.saved();
  const W = Math.round(PICTURE.w * PICTURE.dpi), H = Math.round(PICTURE.h * PICTURE.dpi);
  const shoot = (stepView, offsets) => capturePicture(vp, {
    // printed pages: the plain look whatever the screen shows (no environment backdrop, no shadow cut by the frame)
    width: W, height: H, background: '#ffffff', hide: ONLY_BODIES, lineScale: PICTURE.dpi / 96, plain: true,
    setup: () => {
      vp.setStepView(stepView);
      vp.setExplode(offsets, 1, { trails: st.trails });
      if (view && view !== 'current') turnTo(vp.nav, view);
      fitPoints(vp, shownCorners(vp, { homes: st.trails }), 0.04);
    },
    restore: () => { vp.setStepView(null); ex.apply(); },
  });
  const cover = shoot(null, st.offsets);
  const pics = [];
  for (let k = 1; k <= steps.length; k++) {
    await nextTask(); // the screen gets a frame between pictures
    const s = stepState(steps, k);
    const fly = {};
    for (const id of s.now) if (isMoved(st.offsets[id])) fly[id] = st.offsets[id];
    pics.push(shoot({ hide: s.later, tint: s.now }, fly));
  }
  return { cover, steps: pics };
}

/** host.printPdf options for the build sheets: the cover, the bill of materials, a page per step. */
export async function buildSheetsJobFor(app, { view = 'current' } = {}) {
  const c = await buildContents(app);
  const pics = await stepPictures(app, c.steps, { view });
  const st = app.exploder.saved();
  const job = buildSheetsJob({
    docName: app.doc.name, date: new Date(), cover: pics.cover, bom: c.bom,
    steps: c.steps.map((s, i) => ({
      name: s.name, note: s.note, parts: c.parts[i], picture: pics.steps[i],
      apart: s.bodies.some((id) => isMoved(st.offsets[id])), trails: st.trails,
    })),
  });
  return { job, made: c.made, steps: c.steps.length };
}

/** The camera for the page: yaw / pitch as JDCAD's turntable keeps them (Z up), the field of view, ortho or not. */
function pageView(app, view) {
  const nav = app.vp.nav;
  let f, u, ortho;
  const v = view && view !== 'current' ? VIEWS[view] : null;
  if (v) {
    f = new THREE.Vector3(...v.dir).normalize().negate();
    u = new THREE.Vector3(...v.up).normalize();
    ortho = nav.prefs.camera === 'orthographic' || (nav.prefs.camera === 'perspectiveOrtho' && !!v.face);
  } else {
    const q = nav.quaternion();
    f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    ortho = nav.isOrtho;
  }
  const pitch = Math.acos(Math.max(-1, Math.min(1, -f.z)));
  const yaw = Math.sin(pitch) > 1e-6 ? Math.atan2(-f.x, f.y) : pitch < Math.PI / 2 ? Math.atan2(-u.x, u.y) : Math.atan2(u.x, -u.y);
  const r = (x) => Math.round(x * 1e6) / 1e6;
  return { yaw: r(yaw), pitch: r(pitch), fov: nav.prefs.fov, ortho };
}

/** The web page: one .html with the 3D model, the steps, their parts and notes. */
export async function buildPageFor(app, { view = 'current' } = {}) {
  if (!VIEWER_JS) throw new Error('the web page viewer is missing from this build of AlmostCAD');
  const c = await buildContents(app);
  const vp = app.vp;
  const st = app.exploder.saved();
  const ids = c.steps.flatMap((s) => s.bodies);
  const at = new Map(ids.map((id, i) => [id, i]));
  const model = packModel(ids.map((id) => {
    const b = vp.bodies.get(id);
    const d = b.data;
    // as the plain look shows it: an appearance set on it (or its component, or the top level) in its plain colour, else
    // its own (its physical material's); faces with appearances of their own in theirs
    const set = app.appearanceSet?.(id);
    const color = set ? displayColor(app.appearanceRecord(set)) : hex(bodyColor(b.kind, b.color));
    return {
      name: app.doc.bodyState(id).name || b.name || id, color, off: st.offsets[id] || [0, 0, 0],
      positions: d.positions, normals: d.normals, indices: d.indices, edges: d.edgePositions,
      ...(b.faceApps?.size ? { runs: faceRuns(b.triFace, b.faceApps, color, (a) => displayColor(app.appearanceRecord(a))) } : {}),
    };
  }));
  const row = (r) => ({ item: r.item, qty: r.qty, desc: r.desc, detail: r.detail });
  const icons = {};
  for (const k of ['tl-first', 'tl-prev', 'tl-play', 'tl-pause', 'tl-next', 'tl-last', 'fit', 'explode', 'build-step', 'bodies']) icons[k] = ICONS[k];
  const html = buildPageHTML({
    v: 1, name: app.doc.name, date: new Date().toLocaleDateString(), ...model,
    steps: c.steps.map((s, i) => ({ name: s.name, note: s.note, ...(s.other ? { other: true } : {}), bodies: s.bodies.map((id) => at.get(id)), parts: c.parts[i].map(row) })),
    all: c.bom.map((sec) => ({ label: sec.label, rows: sec.rows.map(row) })),
    trails: st.trails, view: pageView(app, view),
    colors: { edge: hex(COLORS.edge), trail: hex(COLORS.trail), now: hex(COLORS.newPart) },
    icons,
  }, VIEWER_JS);
  return { html, made: c.made, steps: c.steps.length, bytes: html.length };
}

/** Out of a sketch, the flat pattern or an open command, into the DESIGN workspace (what the pictures show). */
async function ready(app) {
  if (app.mode === 'sketch') await app.exitSketchMode(true);
  if (app.mode === 'flat') await app.exitFlatPattern?.();
  if (app.command) await app.cancelCommand();
  if (app.workspace !== 'design') await app.setWorkspace('design');
}

let busy = false;

export async function exportBuildSheets(app) {
  if (busy) return;
  busy = true;
  try {
    await ready(app);
    toast('Preparing the build sheets…', 'info', 1500);
    const { job, made } = await buildSheetsJobFor(app);
    if (made) toast(MADE_NOTE, 'info', 6000);
    const path = await host.printPdf(job);
    if (path) toast(`PDF saved: ${path}`, 'ok');
  } catch (e) {
    if (e instanceof BuildNote) toast(e.message, 'info');
    else toast(`Print failed: ${e.message || e}`, 'error');
  } finally { busy = false; }
}

export async function exportBuildPage(app) {
  if (busy) return;
  busy = true;
  try {
    await ready(app);
    const { html, made } = await buildPageFor(app);
    if (made) toast(MADE_NOTE, 'info', 6000);
    const path = await host.exportFile({ defaultName: `${app.doc.name} build instructions.html`, data: html, filters: [{ name: 'Web page (*.html)', extensions: ['html', 'htm'] }] });
    if (path) toast(`Web page saved: ${path}`, 'ok');
  } catch (e) {
    if (e instanceof BuildNote) toast(e.message, 'info');
    else toast(`Export failed: ${e.message || e}`, 'error');
  } finally { busy = false; }
}
