// RENDER workspace toolset (R2 of the render plan): registers the workspace — one tab with
// SETUP (Appearance, Scene Settings, Physical Material, Move/Copy) and IN-CANVAS RENDER (In-canvas
// Render, R3: the view path traced on the graphics card, incanvas.js; Capture Image) — its commands, the marking menu
// ring, the toolbox pins and the workspace view (workspace.js) that draws the design as the scene sets it up. The Render
// dialog (R4) adds its group when it comes.
import { WORKSPACES } from '../commands/index.js';
import { RenderWorkspace } from './workspace.js';
import { SceneSettingsCmd } from '../commands/sceneSettings.js';
import { CaptureImageCmd } from '../commands/captureImage.js';
import { InCanvasRender } from './incanvas.js';

const RENDER = 'render';
const inRender = (app) => app.workspace === RENDER;
const rcmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: RENDER, enabled: inRender, noRepeat: true, run, ...extra });

export const RENDER_COMMANDS = [
  rcmd('render.open', 'Render', 'render', (app) => app.setWorkspace(RENDER), { context: 'any', enabled: () => true, hidden: true }),
  rcmd('render.sceneSettings', 'Scene Settings', 'scene-settings', async (app) => { await new SceneSettingsCmd(app).start(); }, {
    tip: 'How the picture is set up: the light (environment, brightness, which way it comes from), the background, the ground shadow and the camera (lens, exposure, the picture\'s proportions).',
  }),
  rcmd('render.inCanvas', 'In-canvas Render', 'render-incanvas', async (app) => { await app.inCanvas.toggle(); app.refreshToolbarState(); }, {
    on: (app) => !!app.inCanvas?.on,
    words: ['ray trace', 'path trace', 'raytrace', 'realistic render', 'photo real', 'reflections', 'render preview', 'gpu render'],
    tip: 'Path trace the view on the graphics card: light bouncing between the parts, true reflections and soft shadows, filling in until it reaches its samples, then denoised. Turning or zooming the view, or changing the design or the scene, starts it over. Click again to stop.',
  }),
  rcmd('render.capture', 'Capture Image', 'capture-image', async (app) => { await new CaptureImageCmd(app).start(); }, {
    tip: 'Save the picture RENDER shows as a PNG or JPG, at any size up to 4096 pixels a side (transparent background for a PNG).',
  }),
];

export const RENDER_WORKSPACE = {
  label: 'RENDER', icon: 'render',
  // the toolbox's (S) pinned commands in this workspace
  pins: ['appearance', 'render.sceneSettings', 'material', 'move', 'render.inCanvas', 'render.capture'],
  tabs: [{
    id: 'render', label: 'RENDER', groups: [
      { label: 'SETUP', buttons: ['appearance', 'render.sceneSettings', 'material', 'move'], menu: ['material', 'appearance', 'render.sceneSettings', '-', 'move'] },
      { label: 'IN-CANVAS RENDER', buttons: ['render.inCanvas', 'render.capture'], menu: ['render.inCanvas', 'render.capture'] },
    ],
  }],
};

export const RENDER_RING = {
  ring: ['repeat', 'appearance', 'render.sceneSettings', 'undo', 'redo', 'render.capture', 'move', 'material'],
  list: ['render.sceneSettings', 'render.inCanvas', 'render.capture', '-', 'appearance', 'material', 'move'],
};

export function registerRenderTools(app) {
  app.register(RENDER_COMMANDS);
  // RENDER comes right after DESIGN in the workspace menu
  const rest = Object.entries(WORKSPACES).filter(([k]) => k !== 'design' && k !== RENDER);
  const design = WORKSPACES.design;
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  WORKSPACES.design = design;
  WORKSPACES.render = RENDER_WORKSPACE;
  for (const [k, v] of rest) WORKSPACES[k] = v;
  app.markingRings = app.markingRings || {};
  app.markingRings['ws:render'] = RENDER_RING;
  app.renderWs = new RenderWorkspace(app);
  app.inCanvas = new InCanvasRender(app);
  (app.workspaceViews ||= {}).render = app.renderWs;
}
