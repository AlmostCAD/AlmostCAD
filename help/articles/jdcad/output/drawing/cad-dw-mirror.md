---
program: jdcad
area: DRAWING
kind: command
commands: [dw.mirrorPick, dw.mirrorDraw]
keywords: [mirror duct, mirror pick axis, mirror draw axis, mm, dm, flip a copy, mirrored copy]
related: [cad-guide-modify-duct-on-sheet, cad-dw-move]
order: 44
---
# Mirror - Pick Axis and Mirror - Draw Axis

Make mirrored copies of the duct lines and air devices picked on a shop drawing's duct plan. Their keys are MM and DM.

## How to use them
1. Pick the duct lines (a piece picked takes its whole line) and air devices.
2. **Mirror - Pick Axis** (MM): point at a duct, a wall or a grid line of the background. The copies are drawn mirrored about it. Click to make them.
3. **Mirror - Draw Axis** (DM): click two points of the line to mirror about.

## Good to know
- On a duct, the line is its center line.
- A copy that would land right on top of its line is refused: pick another line to mirror about.
- The copied duct lines are picked afterwards. It is one step in Undo.

## Where they are
{{ui:DRAWING › DUCT › MODIFY}} (Mirror - Draw Axis in the menu) · the keys MM, DM · the right-click (Mirror)

{{show:dw.mirrorPick}}
