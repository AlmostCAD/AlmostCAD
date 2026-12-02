---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.coincident]
keywords: [join points, connect, merge point, point on line, tie together]
related: [cad-sk-c-midpoint, cad-sk-c-fix, cad-guide-sketching]
order: 151
---
# Coincident

Coincident ties a point to another point, or a point onto a curve.

## How to use it
1. In a sketch, pick two things first, then click **Coincident**. It applies at once.
2. Or click **Coincident** first. The prompt reads "Select two points, or a point and a curve". Click the two things.

Two points are merged into one. A point and a curve means the point stays on the curve.

## Tips
- Use it to close a gap in an outline. A shape with a gap cannot be extruded.
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."
- To put a point exactly in the middle of a line, use [Midpoint](cmd:sk.c.midpoint).

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}}

{{show:sk.c.coincident}}
