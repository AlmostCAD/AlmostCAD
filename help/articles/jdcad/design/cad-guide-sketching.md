---
program: jdcad
area: DESIGN
kind: guide
commands: [sketch.create, sketch.finish]
keywords: [2d, draw, sketch tools, constraints, dimensions, fully defined, under defined, blue lines, black lines, profile, closed shape, snap, sketch palette]
related: [cad-sketch-create, cad-sketch-finish, cad-sk-dim, cad-sk-line, cad-sk-rect, cad-guide-parameters, cad-guide-solids]
order: 4
---
# Sketching

A sketch is a flat drawing on a plane or a flat face. It is where every solid begins. This guide takes you from a blank sketch to a shape that is ready to extrude.

## Make a sketch
1. Click [Create Sketch](cmd:sketch.create) in {{ui:DESIGN › SOLID › CREATE}}.
2. Click an origin plane or a flat face. The view turns to look straight at it.
3. The SKETCH tab opens. Draw with the tools in **CREATE**.

## Draw a shape
1. Pick a tool. The common ones are [Line](cmd:sk.line) ({{key:L}}), [2-Point Rectangle](cmd:sk.rect) ({{key:R}}), [Center Diameter Circle](cmd:sk.circle) ({{key:C}}) and [3-Point Arc](cmd:sk.arc3).
2. Click to place the points. Many tools show boxes by the cursor.
3. Type a number to fill the first box. Press {{key:Tab}} to go to the next box. Press {{key:Enter}} to place the shape. Typed sizes become dimensions.
4. Press {{key:Esc}} to end the tool.

More tools are in the menu under the **CREATE** group name: the other rectangles, circles and arcs, polygons, slot, spline, point, mirror and patterns. [Project](cmd:sk.project) ({{key:P}}) copies body edges into the sketch.

## Fix the sketch with constraints
Constraints tell the sketch how shapes relate: level, plumb, equal, tangent and so on.
1. Many are added for you as you draw. A line drawn close to level becomes level.
2. To add one, pick the things first, then click the constraint in **CONSTRAINTS**. It applies at once. Or click the constraint, then click the things.
3. If a constraint fights with a dimension or another constraint, AlmostCAD undoes it and says so.

See [Horizontal/Vertical](cmd:sk.c.hv), [Coincident](cmd:sk.c.coincident), [Tangent](cmd:sk.c.tangent), [Equal](cmd:sk.c.equal), [Parallel](cmd:sk.c.parallel) and [Perpendicular](cmd:sk.c.perpendicular).

## Add dimensions
1. Click [Sketch Dimension](cmd:sk.dim) or press {{key:D}}.
2. Click the geometry, then click where the dimension text goes.
3. Type the size and press {{key:Enter}}.
4. To change it later, double-click the number.

A dimension that would over-constrain the sketch is added as a driven (reference) dimension, shown in parentheses. It reads out a size but does not control it.

## Know when it is done
Colors tell you how well the sketch is held:
| Color | Meaning |
| --- | --- |
| Blue | Under-defined. Something can still move. |
| Black (white on the dark theme) | Fully defined. Nothing can move. |
| Orange, dashed | Construction geometry. |
| Purple | Projected geometry. |
| Red | A conflict. |

Add dimensions and constraints until the shape turns black. Then nothing in it can drift when you change something else.

## The sketch palette
The palette sits by the sketch. It has **Look At**, **Sketch Grid**, **Snap**, **Slice**, **Show Profile**, **Show Points**, **Show Dimensions**, **Show Constraints** and **Show Projected Geometries**. It also has the **Linetype** button, for [Normal / Construction](cmd:sk.construction), and **Finish Sketch**.

## Finish the sketch
Click [Finish Sketch](cmd:sketch.finish). You are back in the SOLID tab and the sketch is in the timeline. Double-click it in the timeline to open it again.

> Shop tip: Draw the sketch full size with real dimensions, then change the sizes. It is easier than guessing and fixing later.
