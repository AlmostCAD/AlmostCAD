---
program: jdcad
area: DRAWING
kind: command
commands: [dw.draftSettings, dw.mode.grid, dw.mode.gsnap, dw.mode.ortho, dw.mode.polar, dw.mode.osnap, dw.mode.otrack, dw.mode.dyn]
keywords: [drafting settings, which snaps, snap settings, polar angle, increment angle, grid spacing, status bar toggles, grid, snap, ortho, polar, osnap, otrack, dyn, f3, f7, f8, f9, f10, f11, f12]
related: [cad-guide-drafting-aids]
order: 72
---
# Drafting Settings and the drafting aids

The toggles at the bottom right of a drawing sheet turn the drafting aids on and off. A lit toggle is on:
- **GRID (F7)**: dots on the paper.
- **SNAP (F9)**: the pointer steps on the grid.
- **ORTHO (F8)**: straight across or up and down from the last point.
- **POLAR (F10)**: the angles every increment, with a guide line.
- **OSNAP (F3)**: the object snaps.
- **OTRACK (F11)**: lines from the snap points you rest on.
- **DYN (F12)**: the length and angle beside the pointer.

To start, OSNAP, OTRACK and DYN are on. ORTHO and POLAR put each other off. Each has a command of its own too, which the command palette finds.

## Drafting Settings
The gear beside the toggles opens it. It is also in the STYLE and MEASURE menus of the DRAFT tab.
- **Object snaps on (F3)**, and which of the twelve object snaps run: Endpoint, Midpoint, Center, Node (points), Quadrant, Intersection, Extension, Perpendicular, Tangent, Nearest, Apparent Intersection, Parallel. **Select All** and **Clear All** set them all.
- **Increment Angle**: POLAR's angle, one of 90°, 45° (to start), 30°, 22.5°, 18°, 15°, 10° or 5°.
- **Spacing**: the grid's spacing on the paper, 1/4" to start.

What you set is kept for next time.

{{show:dw.draftSettings}}
