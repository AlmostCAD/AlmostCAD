---
program: jdcad
area: DESIGN
kind: command
commands: [sk.autoConstrain]
keywords: [autoconstrain, auto constrain, fully define, add constraints, clean up sketch, tolerance]
related: [cad-sk-underlist, cad-sk-dim, cad-guide-sketch-curves-text, cad-guide-sketching]
order: 150
---
# AutoConstrain

AutoConstrain adds the constraints a sketch almost keeps already: points that nearly touch, lines that are nearly level, and so on. It can also add the dimensions that fully define the sketch. A list shows everything it will add before you click OK.

## How to use it
1. In a sketch, click **AutoConstrain**. It is in the menu under **CONSTRAINTS** in the SKETCH tab.
2. Set the tolerances. The sketch shows the result at once, and the list shows each constraint and dimension it adds.
3. Untick anything in the list you do not want. Point at a row to light up what it is on.
4. Click **OK**. Everything goes in as one step: {{key:Ctrl+Z}} takes it all back.

## The dialog
- **Tolerance**: how close two points must be to join, or a point to a line's middle (default 1/64"). It takes an expression.
- **Angle Tolerance**: how near to level, plumb, parallel, square or smooth a line must be (default 1 degree, less than 45).
- **CONSTRAINTS**: tick the kinds it may add: Coincident, Concentric, Horizontal/Vertical, Midpoint, Tangent, Perpendicular, Parallel, Equal.
- **Add Dimensions**: also add the dimensions that fully define the sketch. Sizes come first (line lengths, circle diameters, arc radii, an ellipse's radii), then how far points sit from the origin. Each dimension is the size it already measures.
- The line above the list says how many constraints and dimensions it adds and how many degrees of freedom are left.

## What it looks for
- Coincident: points closer than the tolerance join; an end of a curve near a line (between its ends) sits on it.
- Concentric: two circle or arc centers closer than the tolerance.
- Horizontal/Vertical: lines nearly level or plumb.
- Midpoint: a point near a line's middle.
- Tangent: a line and an arc, or two arcs, meeting at an end nearly smoothly.
- Perpendicular and Parallel: lines nearly square or nearly parallel.
- Equal: lines nearly the same length; circles and arcs nearly the same size.

Each one is tried on the sketch first. One that changes nothing (the sketch already holds it) or fights what is there is left out, so the list is only what the sketch needs.

AutoConstrain remembers its settings for next time.

## AutoConstrain on Finish
Tick **AutoConstrain on Finish** in the SKETCH PALETTE. Then every [Finish Sketch](cmd:sketch.finish) first adds the constraints the sketch almost keeps, with the last AutoConstrain's tolerances and kinds, as one step (no dimensions). A message says how many it added.

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}} (open the menu under the group name)

{{show:sk.autoConstrain}}
