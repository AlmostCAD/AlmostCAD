---
program: jdcad
area: CUT
kind: command
commands: [cut.rotate]
keywords: [turn part, rotate on sheet, manual nesting]
related: [cad-guide-cut-nesting, cad-cut-swap]
order: 40
---
# Rotate Part

Rotate Part turns the picked part on its sheet about its middle, by the nest's rotation step.

## How to use it
1. Click a part on a sheet.
2. Press {{key:R}} (or {{key:Shift+R}} to turn it the other way), or click {{ui:CUT > NEST > ARRANGE > Rotate Part}}, or **Rotate Part** in the NEST panel.

It turns only the way its Rotation rule allows: a part with **None (as drawn)** keeps its turn, one with **0 or 180 only** turns over end for end. If the part would come closer than the part gap to another part, or into the edge margin, it does not turn and says why.

## Moving a part by hand
Drag a part to move it. It snaps to 1/16 in; hold {{key:Shift}} to move it freely. While you drag, the part turns red where it may not land. A part dropped on another part, closer than the part gap, inside the edge margin or off the sheet goes back where it was, and says why. Every move is one Undo step.
