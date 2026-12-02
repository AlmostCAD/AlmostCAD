---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimArc]
keywords: [arc length, dimarc, arc dimension, length along an arc, elbow length, throat, heel, center line length, radius elbow, curved length]
related: [cad-dw-dim, cad-dw-dimordinate, cad-dw-dimspace]
order: 150
---
# Arc Length

Arc Length measures the length along an arc, with an arc mark by the number. Use it on a radius elbow's center line, throat or heel on a duct plan, or on a drafting arc.

## How to use it
1. Click **Arc Length**.
2. Point at an arc. The arc under the pointer lights up. On a radius elbow that is its center line, its throat or its heel, whichever you point at. Click it.
3. Click where the dimension goes. How far out you click sets how far its arc sits from the one it measures.

{{key:Esc}} drops the arc you picked so you can pick another. With nothing picked, it ends the command.

## The dialog
- **Arc Length Symbol**: where the arc mark goes. **Before** the number (the start), **Above** it, or **None**.
- **Part of the Arc**: off to start. Turn it on and, after you pick the arc, click where the part you want starts and where it ends.

## Good to know
- On an arc that turns 90 degrees or less, the extension lines run parallel to each other, the way the arc's middle faces. On a wider arc they run along its radii.
- On a duct plan it follows the elbow. Resize the duct and the length reads the new size. If the elbow is gone, it keeps its last spot.
- A mitered elbow has no arc to measure. Measure it with [Dimension](cmd:dw.dim).
- On a drafting arc it follows the arc when you edit the drafting.
- Each arc length is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} (in the group's menu)

{{show:dw.dimArc}}
