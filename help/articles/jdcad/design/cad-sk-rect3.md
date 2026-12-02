---
program: jdcad
area: DESIGN
kind: command
commands: [sk.rect3]
keywords: [rotated rectangle, angled rectangle, tilted rectangle, three point rectangle]
related: [cad-sk-rect, cad-sk-rectcenter, cad-guide-sketching]
order: 112
---
# 3-Point Rectangle

3-Point Rectangle draws a rectangle at any angle. You set one edge first, then the width.

## How to use it
1. In a sketch, click **3-Point Rectangle**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click two points. They are the ends of the first edge, and they can be at any angle.
3. Move the cursor to one side and click. The distance from the first edge sets the width of the rectangle.

## The first edge
While you place the first edge, it shows the same cue as [Line](cmd:sk.line): red with a red dashed line running on and the Horizontal symbol when the edge is level, green with the Vertical symbol when it is plumb. The rectangle is the same either way.

## What it adds for you
Four lines. The sides are tied together with perpendicular and parallel constraints, so the shape stays a true rectangle if you change a dimension later.

## Tips
- Click the first two points on existing geometry to set the angle from it.
- To size it, use [Sketch Dimension](cmd:sk.dim) on the edges after it is drawn.
- If the rectangle will be level, [2-Point Rectangle](cmd:sk.rect) is quicker.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.rect3}}
