---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.hv]
keywords: [horizontal, vertical, level, plumb, square up, make level, make plumb]
related: [cad-sk-c-perpendicular, cad-sk-c-parallel, cad-guide-sketching]
order: 150
---
# Horizontal/Vertical

Horizontal/Vertical makes a line level or plumb, or lines two points up level or plumb.

## How to use it
1. In a sketch, pick the line first, or two points. Then click **Horizontal/Vertical**. It applies at once.
2. Or click **Horizontal/Vertical** first. The prompt reads "Select a line, or two points". Click the line or the two points.

The line becomes level or plumb, whichever is closer to how it is now. Two points are lined up level or plumb the same way.

## Tips
- Lines you draw close to level or plumb get this constraint by themselves.
- If the constraint fights with a dimension or another constraint, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."
- A line with this constraint on it shows an icon next to it. Show or hide constraint icons with **Show Constraints** in the sketch palette.

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}}

{{show:sk.c.hv}}
