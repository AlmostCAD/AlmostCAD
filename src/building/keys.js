// BUILDING's chord keys (0.106.0, part B2): two capital letters typed one after the other on the canvas, matched by the shared
// matcher (src/ui/chords.js). Each runs the ribbon command of the same tool. A test lists no clash inside this table.
import { ChordKeys } from '../ui/chords.js';

const run = (id) => (w) => w.app.runCommand(id);
export const BUILDING_KEYS = {
  WA: { label: 'Wall', run: run('building.wall') },
  DR: { label: 'Door', run: run('building.door') },
  WN: { label: 'Window', run: run('building.window') },
  FL: { label: 'Sketch Floor', run: run('building.floor') },
  CE: { label: 'Ceiling by Room', run: run('building.ceilingRoom') },
  RF: { label: 'Roof', run: run('building.roof') },
  RM: { label: 'Room', run: run('building.room') },
  ST: { label: 'Stair', run: run('building.stair') },
  GD: { label: 'Grid Line', run: run('building.gridLine') },
  LV: { label: 'Level', run: run('building.level') },
  MV: { label: 'Move', run: run('building.move') },
  CO: { label: 'Copy', run: run('building.copy') },
  RO: { label: 'Rotate', run: run('building.rotate') },
};

export const buildingChords = (ws) => new ChordKeys({ table: BUILDING_KEYS, host: ws, say: (m) => ws.app.updateHint(m) });
