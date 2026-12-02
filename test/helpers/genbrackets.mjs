// Two made-up test brackets for GENERATIVE DESIGN's tests (the kernel's display form; inches, lbf, steel):
// a wall bracket (a pad on a wall, a pad out at the end loaded down) and a pedestal bracket (a base plate, a top pad
// loaded two ways, a clearance block through the middle).
import { boxSurface } from '../../src/sim/topo/generative.js';

export const A36 = { key: 'a36', name: 'A36 steel', E: 29e6, nu: 0.26, Fy: 36000, density: 0.2836 };
export const AL6061 = { key: '6061-t6', name: '6061-T6 aluminum', E: 10e6, nu: 0.33, Fy: 35000, density: 0.0975 };
// box faces: 0 bottom (-z), 1 top (+z), 2 front (-y), 3 back (+y), 4 left (-x), 5 right (+x)
export const BOX = { bottom: 0, top: 1, front: 2, back: 3, left: 4, right: 5 };

/** The wall bracket: wall pad x 0..0.5, load pad x 5.5..6 (z 1..2), 1 thick in y; fixed at the wall, 200 lbf down. */
export function wallBracket(extra = {}) {
  const wall = { ...boxSurface([0, 0, 0], [0.5, 1, 3]), role: 'preserve', name: 'Wall pad' };
  const tip = { ...boxSurface([5.5, 0, 1], [6, 1, 2]), role: 'preserve', name: 'Load pad' };
  return {
    type: 'generative', bodies: [wall, tip], material: A36,
    cases: [{ name: 'Load case 1', supports: [{ kind: 'fixed', faces: [{ body: 0, face: BOX.left }] }], loads: [{ kind: 'force', faces: [{ body: 1, face: BOX.top }], F: [0, 0, -200] }] }],
    objective: { kind: 'minMass', sf: 2 }, method: { kind: 'unrestricted' }, resolution: 'coarse', iterations: 30, ...extra,
  };
}

/** The pedestal: a base plate (bottom fixed), a top pad loaded 500 lbf down (case 1) and 150 lbf sideways (case 2),
 * a clearance block in the middle kept empty. */
export function pedestalBracket(extra = {}) {
  const base = { ...boxSurface([0, 0, 0], [4, 1.5, 0.25]), role: 'preserve', name: 'Base' };
  const top = { ...boxSurface([1.5, 0, 3], [2.5, 1.5, 3.25]), role: 'preserve', name: 'Top pad' };
  const clear = { ...boxSurface([1.6, -1, 1], [2.4, 2.5, 2]), role: 'obstacle', name: 'Clearance' };
  const fix = [{ kind: 'fixed', faces: [{ body: 0, face: BOX.bottom }] }];
  return {
    type: 'generative', bodies: [base, top, clear], material: A36,
    cases: [
      { name: 'Down', supports: fix, loads: [{ kind: 'force', faces: [{ body: 1, face: BOX.top }], F: [0, 0, -500] }] },
      { name: 'Side', supports: fix, loads: [{ kind: 'force', faces: [{ body: 1, face: BOX.right }], F: [-150, 0, 0] }] },
    ],
    objective: { kind: 'minMass', sf: 2 }, method: { kind: 'unrestricted' }, resolution: 'coarse', iterations: 30, obstacleOffset: 0.1, ...extra,
  };
}
