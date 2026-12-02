---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.parallel]
keywords: [parallel lines, same direction, line up parallel]
related: [cad-sk-c-perpendicular, cad-sk-c-collinear, cad-sk-c-hv]
order: 154
---
# Parallel

Parallel keeps two lines running in the same direction.

## How to use it
1. In a sketch, pick the two lines first, then click **Parallel**. It applies at once.
2. Or click **Parallel** first. The prompt reads "Select two lines". Click the two lines.

## Tips
- Lines that are both level or both plumb are already parallel through the Horizontal/Vertical constraint.
- To also put them on one line, use [Collinear](cmd:sk.c.collinear).
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}}

{{show:sk.c.parallel}}
