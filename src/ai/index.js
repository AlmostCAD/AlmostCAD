// The brain (0.37.0, decision 19): one command that shows or hides the BRAIN panel, in DESIGN's UTILITIES tab and
// TAKEOFF's CHECK tab (the two places its tools work), and the panel itself (src/ui/brainPanel.js over
// src/app/brain.js). Registered after the toolsets so both tabs are there.
import { WORKSPACES } from '../commands/index.js';
import { BrainPanel } from '../ui/brainPanel.js';

export const BRAIN_CMD = 'ai.brain';

const BRAIN_COMMANDS = [
  {
    id: BRAIN_CMD, label: 'Brain', icon: 'brain', context: 'any', noRepeat: true,
    tip: 'Show or hide the Brain panel: ask the local AI model to change the design or the takeoff in plain words. Every change is one undo step.',
    run: (app) => app.brain?.toggle(),
  },
];

/** An AI group with the command, once, in a workspace's tab (before the group named, or at the end). */
function addGroup(ws, tabId, before) {
  const tab = ws?.tabs?.find((t) => t.id === tabId);
  if (!tab || tab.groups.some((g) => g.label === 'AI')) return;
  const g = { label: 'AI', buttons: [BRAIN_CMD], menu: [BRAIN_CMD] };
  const at = tab.groups.findIndex((x) => x.label === before);
  if (at < 0) tab.groups.push(g); else tab.groups.splice(at, 0, g);
}

export function registerBrain(app) {
  app.register(BRAIN_COMMANDS);
  addGroup(WORKSPACES.design, 'utilities', 'PREFERENCES');
  addGroup(WORKSPACES.takeoff, 'check', null);
  app.brain = new BrainPanel(app);
}
