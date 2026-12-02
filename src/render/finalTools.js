// RENDER's lights, decals and final renders (0.113.0): registers the commands — Scene Light (Point / Spot / Area /
// Directional), Decal (also DESIGN > SOLID > INSERT), Render, Render Gallery — into the RENDER tab (SETUP gets the light
// and the decal, a RENDER group the final render and its gallery), the browser's Lights and Decals folders, the decal's
// resolver, and the app's parts: app.lights, app.decals, app.renderQueue, app.renderGallery.
import { WORKSPACES } from '../commands/index.js';
import { SceneLights } from './sceneLights.js';
import { DecalLayer } from './decals.js';
import { RenderQueue } from './finalRender.js';
import { RenderGallery } from '../ui/renderGallery.js';
import { openRenderDialog } from '../ui/renderDialog.js';
import { SceneLightCmd } from '../commands/sceneLight.js';
import { DecalCmd } from '../commands/decal.js';
import { kindLabel } from './lights.js';
import { showMenu } from '../ui/dom.js';

const RENDER = 'render';
const inRender = (app) => app.workspace === RENDER;
const modelOrRender = (app) => app.workspace === 'design' || app.workspace === RENDER;
const rcmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: RENDER, enabled: inRender, noRepeat: true, run, ...extra });
const light = (kind) => async (app, args) => {
  if (app.mode === 'sketch') await app.exitSketchMode(true);
  await new SceneLightCmd(app, { id: 'render.light', label: 'Scene Light', icon: 'scene-light' }, { kind: args?.kind || kind, edit: args?.edit || null }).start();
};

export const FINAL_COMMANDS = [
  rcmd('render.light', 'Scene Light', 'scene-light', light('point'), {
    words: ['lamp', 'light', 'spot light', 'point light', 'area light', 'sun', 'directional light', 'lighting'],
    tip: 'Put a light in the scene: a point (a bulb), a spot with its cone, an area (a rectangle: a light panel, a window) or a directional light (the sun). Its colour or colour temperature and how bright, in lumens (lux for the sun). It lights the realistic look and the renders.',
  }),
  ...['point', 'spot', 'area', 'directional'].map((k) => rcmd(`render.light.${k}`, kindLabel(k), `light-${k}`, light(k), {
    tip: { point: 'A light that shines every way from one point, as a bulb does.', spot: 'A light that shines a cone one way, with a soft edge (its falloff).', area: 'A rectangle that shines one way: a light panel, a softbox, a window.', directional: 'Light from one direction across the whole scene, as the sun\'s.' }[k],
  })),
  {
    id: 'decal', label: 'Decal', icon: 'decal', context: 'model', alsoIn: [RENDER], enabled: modelOrRender, featureType: 'decal', edits: 'decal',
    words: ['sticker', 'logo', 'nameplate', 'label', 'picture on face', 'image on face', 'decal'],
    tip: 'Put a picture (PNG or JPG; see-through parts stay see-through) on a face, or wrapped across faces: a logo on a unit, a nameplate, a label round a duct. Move, turn and size it on the face; it shows in the view and in renders, and is kept inside the design.',
    run: async (app, args) => {
      if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      await new DecalCmd(app, { id: 'decal', label: 'Decal', icon: 'decal', featureType: 'decal', baseName: 'Decal' }, args?.edit || null).start();
    },
  },
  rcmd('render.final', 'Render', 'render-final', (app) => openRenderDialog(app), {
    words: ['render to file', 'final render', 'ray trace to file', 'high resolution render', 'photo', '4k render'],
    tip: 'Path trace the scene to a picture file at the size you pick (up to 4K), to a quality (samples) or for a set time, while you keep working. It goes into the Render Gallery, where you open it, save it as PNG or JPG, or delete it.',
  }),
  rcmd('render.gallery', 'Render Gallery', 'render-gallery', (app) => app.renderGallery.toggle(), {
    on: (app) => !!app.renderGallery?.open,
    tip: 'Show or hide the Render Gallery: the renders running and waiting (with their progress and Cancel) and the finished pictures of this design.',
  }),
];

export function registerRenderExtras(app) {
  app.register(FINAL_COMMANDS);
  app.lights = new SceneLights(app);
  app.decals = new DecalLayer(app);
  app.renderQueue = new RenderQueue(app);
  app.renderGallery = new RenderGallery(app);
  // the RENDER tab: the light and the decal in SETUP, the final render and its gallery in a RENDER group
  const tab = WORKSPACES.render?.tabs?.find((t) => t.id === 'render');
  if (tab && !tab.groups.some((g) => g.label === 'RENDER')) {
    const setup = tab.groups.find((g) => g.label === 'SETUP');
    if (setup) {
      setup.buttons.splice(2, 0, 'render.light', 'decal');
      setup.menu.push('-', 'render.light.point', 'render.light.spot', 'render.light.area', 'render.light.directional', '-', 'decal');
    }
    tab.groups.push({ label: 'RENDER', buttons: ['render.final', 'render.gallery'], menu: ['render.final', 'render.gallery'] });
  }
  if (WORKSPACES.render?.pins && !WORKSPACES.render.pins.includes('render.final')) WORKSPACES.render.pins.push('render.light', 'render.final');
  // DESIGN > SOLID > INSERT: Decal
  const insert = WORKSPACES.design.tabs.find((t) => t.id === 'solid')?.groups.find((g) => g.label === 'INSERT');
  if (insert && !insert.menu.includes('decal')) insert.menu.push('-', 'decal');
  // the browser: Lights and Decals (DESIGN and RENDER)
  (app.sceneSections ||= []).push((B) => app.lights.browserSection(B), (B) => app.decals.browserSection(B, showMenu));
}
