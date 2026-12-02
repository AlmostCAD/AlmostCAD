// The ANIMATION workspace (0.113.0): storyboards of the design on a time bar. A workspace of its own after RENDER (as the
// app's other workspaces are, each with its own tab and panels), because a storyboard needs the bottom of the window for
// its time bar where DESIGN keeps its timeline, and plays the design moving while DESIGN's model stays as it is.
// Tab ANIMATION: STORYBOARD (New Storyboard), TRANSFORM (Transform Components), EXPLODE (Auto Explode One Level / All
// Levels, Collapse), VIEW (Capture View), ANNOTATION (Show / Hide, Opacity), PUBLISH (Publish Video). Publish Video is also
// in RENDER's RENDER group (a turntable) and DESIGN's MOTION menu (a motion study).
import { WORKSPACES } from '../commands/index.js';
import { AnimationWorkspace, ANIM } from './workspace.js';
import { StoryboardPanel } from '../ui/storyboardPanel.js';
import { StoryActionCmd } from '../commands/storyAction.js';
import { openPublishVideo } from '../ui/publishVideo.js';
import { toast } from '../ui/dom.js';

const inAnim = (app) => app.workspace === ANIM;
const acmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: ANIM, enabled: inAnim, noRepeat: true, run, ...extra });
const dlg = (id, kind, label, icon, opts = {}) => async (app, args) => {
  await new StoryActionCmd(app, { id, label, icon }, { kind, ...opts, ...(args || {}) }).start();
};
const quick = (fn) => (app) => { try { fn(app); } catch (e) { toast(e.message, 'warn', 4500); } };

export const ANIM_COMMANDS = [
  acmd('anim.open', 'Animation', 'animation', (app) => app.setWorkspace(ANIM), { context: 'any', enabled: () => true, hidden: true }),
  acmd('anim.newStoryboard', 'New Storyboard', 'storyboard', (app) => app.animWs.newStoryboard(), {
    words: ['storyboard', 'animation', 'new animation'],
    tip: 'A new storyboard: its own time bar of camera moves, moving parts, explodes and fades. A design keeps several; the tabs on the time bar pick the one shown.',
  }),
  acmd('anim.transform', 'Transform Components', 'anim-transform', dlg('anim.transform', 'transform', 'Transform Components', 'anim-transform'), {
    words: ['move', 'rotate', 'turn', 'keyframe', 'animate part'],
    tip: 'Move and turn components (or bodies) over a time, from the playhead: drag the handle or type the move.',
  }),
  acmd('anim.explodeOne', 'Auto Explode: One Level', 'anim-explode-one', quick((app) => app.animWs.addAction('explode', { level: 'one' })), {
    words: ['explode', 'pull apart'],
    tip: 'Pull the design apart at the playhead, each top-level component as one piece.',
  }),
  acmd('anim.explodeAll', 'Auto Explode: All Levels', 'anim-explode-all', quick((app) => app.animWs.addAction('explode', { level: 'all' })), {
    words: ['explode', 'pull apart', 'exploded view'],
    tip: 'Pull the design apart at the playhead, every body on its own (screws come out of their holes).',
  }),
  acmd('anim.collapse', 'Collapse', 'anim-collapse', quick((app) => app.animWs.addAction('collapse')), {
    words: ['put together', 'unexplode', 'assemble'],
    tip: 'Put back together what the explodes before the playhead pulled apart.',
  }),
  acmd('anim.view', 'Capture View', 'anim-view', dlg('anim.view', 'view', 'Capture View', 'anim-view'), {
    words: ['camera', 'view', 'keyframe camera', 'fly'],
    tip: 'The camera moves to the view on screen now: turn and zoom the view first, then capture it at the playhead.',
  }),
  acmd('anim.showHide', 'Show / Hide', 'anim-show-hide', dlg('anim.showHide', 'visibility', 'Show / Hide', 'anim-show-hide'), {
    words: ['hide', 'show', 'visibility'],
    tip: 'Show or hide components at the playhead.',
  }),
  acmd('anim.opacity', 'Opacity', 'anim-opacity', dlg('anim.opacity', 'opacity', 'Opacity', 'anim-opacity'), {
    words: ['fade', 'transparent', 'see through', 'ghost'],
    tip: 'Fade components to see through them, over a time from the playhead.',
  }),
  acmd('anim.edit', 'Edit Action', 'edit', async (app, args) => {
    const a = app.animWs.current()?.actions.find((x) => x.id === args?.edit);
    if (!a) { toast('Pick an action on the time bar to edit', 'info'); return; }
    await new StoryActionCmd(app, { id: 'anim.edit', label: 'Edit Action', icon: 'edit' }, { edit: a.id }).start();
  }, { hidden: true }),
  {
    id: 'anim.publish', label: 'Publish Video', icon: 'publish-video', context: 'any', noRepeat: true,
    enabled: (app) => ['design', 'render', ANIM].includes(app.workspace),
    words: ['video', 'mp4', 'movie', 'gif', 'turntable', 'export animation', 'record'],
    tip: 'Save a storyboard, a motion study or a turntable as an MP4 video (720p, 1080p or 4K, H.264) or an animated GIF.',
    run: async (app) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      return openPublishVideo(app);
    },
  },
];

export const ANIM_WORKSPACE = {
  label: 'ANIMATION', icon: 'animation',
  pins: ['anim.transform', 'anim.explodeAll', 'anim.view', 'anim.showHide', 'anim.publish'],
  tabs: [{
    id: 'animation', label: 'ANIMATION', groups: [
      { label: 'STORYBOARD', buttons: ['anim.newStoryboard'], menu: ['anim.newStoryboard'] },
      { label: 'TRANSFORM', buttons: ['anim.transform'], menu: ['anim.transform'] },
      { label: 'EXPLODE', buttons: ['anim.explodeOne', 'anim.explodeAll', 'anim.collapse'], menu: ['anim.explodeOne', 'anim.explodeAll', '-', 'anim.collapse'] },
      { label: 'VIEW', buttons: ['anim.view'], menu: ['anim.view'] },
      { label: 'ANNOTATION', buttons: ['anim.showHide', 'anim.opacity'], menu: ['anim.showHide', 'anim.opacity'] },
      { label: 'PUBLISH', buttons: ['anim.publish'], menu: ['anim.publish'] },
    ],
  }],
};

export const ANIM_RING = {
  ring: ['repeat', 'anim.transform', 'anim.view', 'undo', 'redo', 'anim.explodeAll', 'anim.showHide', 'anim.publish'],
  list: ['anim.newStoryboard', 'anim.transform', 'anim.explodeOne', 'anim.explodeAll', 'anim.collapse', '-', 'anim.view', 'anim.showHide', 'anim.opacity', '-', 'anim.publish'],
};

export function registerAnimation(app) {
  app.register(ANIM_COMMANDS);
  // ANIMATION right after RENDER in the workspace menu
  const entries = Object.entries(WORKSPACES).filter(([k]) => k !== ANIM);
  const at = entries.findIndex(([k]) => k === 'render');
  entries.splice(at >= 0 ? at + 1 : entries.length, 0, [ANIM, ANIM_WORKSPACE]);
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  for (const [k, v] of entries) WORKSPACES[k] = v;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${ANIM}`] = ANIM_RING;
  app.animWs = new AnimationWorkspace(app);
  app.storyboardPanel = new StoryboardPanel(app);
  (app.workspaceViews ||= {})[ANIM] = app.animWs;
  // Publish Video beside Record Animation… (DESIGN's MOTION menu) and in RENDER's RENDER group (a turntable)
  const motion = WORKSPACES.design.tabs.find((t) => t.id === 'solid')?.groups.find((g) => g.label === 'MOTION');
  if (motion && !motion.menu.includes('anim.publish')) motion.menu.splice(motion.menu.indexOf('motion.record') + 1, 0, 'anim.publish');
  const rgroup = WORKSPACES.render?.tabs?.[0]?.groups.find((g) => g.label === 'RENDER');
  if (rgroup && !rgroup.menu.includes('anim.publish')) rgroup.menu.push('-', 'anim.publish');
}
