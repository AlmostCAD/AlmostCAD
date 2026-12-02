---
program: jdcad
area: DRAWING
kind: command
commands: [dw.centermark]
keywords: [hole center, circle center, cross, center cross, bolt hole center]
related: [cad-dw-centerline, cad-dw-dim]
order: 120
---
# Center Mark

Center Mark puts a small cross at the center of a hole, circle or arc on a view.

## How to use it
1. Click **Center Mark**.
2. Click a circle or arc on a view. The circle lights up as you move over it.
3. Keep clicking to mark more. Press {{key:Esc}} to finish.

## Tips
- The mark is tied to the circle in the design. If the hole moves, the mark moves with it.
- It only snaps to circles and arcs. To draw a line through the center use [Centerline](cmd:dw.centerline).
- A mark is its own item. Select it and press {{key:Del}} to remove it.

## Where it is
{{ui:DRAWING › DRAWING › GEOMETRY}}

{{show:dw.centermark}}
