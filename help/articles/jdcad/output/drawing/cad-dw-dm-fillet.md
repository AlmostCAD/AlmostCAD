---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.fillet, dw.dm.chamfer, dw.dm.blend]
keywords: [fillet drafting, round a corner, radius, chamfer, bevel a corner, cut the corner, blend curve, smooth curve between lines, fl, cha, trim off]
related: [cad-guide-modify-drafting, cad-dw-dm-trim]
order: 67
---
# Fillet, Chamfer and Blend Curve

## Fillet (FL)
Click two drafting lines on the parts that stay. An arc of the **Radius** (6" to start) rounds the corner, and the lines are cut back, or run on, to it.
- **Radius** 0 makes a sharp corner.
- With **Trim** off, the lines stay as they are and the arc is added. With Radius 0 and Trim off, nothing changes.
- Click two straight sides of one polyline to round the corner between them. The polyline is always rounded in place: Trim does not apply to it.

## Chamfer (CHA)
Click two drafting lines on the parts that stay. The corner is cut off **Distance 1** back along the first line and **Distance 2** back along the second (3" each to start).

## Blend Curve
Click near the end of a drafting line, arc or polyline, then near the end of another. A smooth curve joins the two ends.

## Where they are
{{ui:DRAWING › DRAFT › TRIM}} (Chamfer and Blend Curve in its menu) · the keys FL, CHA

{{show:dw.dm.fillet}}
