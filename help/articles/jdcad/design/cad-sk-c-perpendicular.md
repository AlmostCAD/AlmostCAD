---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.perpendicular]
keywords: [square, right angle, 90 degrees, at a right angle, normal]
related: [cad-sk-c-parallel, cad-sk-c-hv]
order: 155
---
# Perpendicular

Perpendicular keeps two lines at a right angle (90 degrees).

## How to use it
1. In a sketch, pick the two lines first, then click **Perpendicular**. It applies at once.
2. Or click **Perpendicular** first. The prompt reads "Select two lines". Click the two lines.

## Tips
- Lines you draw square to the last one get this constraint by themselves.
- You can also dimension an angle of 90 deg with [Sketch Dimension](cmd:sk.dim), but the constraint is simpler.
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}}

{{show:sk.c.perpendicular}}
