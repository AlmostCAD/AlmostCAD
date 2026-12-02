---
program: jdcad
area: DESIGN
kind: command
commands: [sk.point]
keywords: [point, hole center, center mark, drill point]
related: [cad-hole, cad-sk-dim, cad-sk-c-midpoint]
order: 124
---
# Point

Point puts a single point in the sketch. Use it to mark where a hole goes.

## How to use it
1. In a sketch, click **Point**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click where the point goes. Click as many times as you need.
3. Press {{key:Esc}} when you are done.

## What it adds for you
If you click on a line or a curve, the point is tied to it. If you click the middle of a line, it is tied to the midpoint.

## Tips
- Fix the point with [Sketch Dimension](cmd:sk.dim): dimension it from the origin or from an edge.
- Finish the sketch, then pick the points in [Hole](cmd:hole) to drill them all at once.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.point}}
