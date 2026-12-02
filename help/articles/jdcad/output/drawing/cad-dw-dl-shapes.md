---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dl.polygon, dw.dl.ellipse, dw.dl.ellipseArc, dw.dl.slot, dw.dl.donut]
keywords: [polygon, pol, hexagon, inscribed, circumscribed, ellipse, el, partial ellipse, elliptical arc, slot, obround, donut, do, filled dot, ring]
related: [cad-guide-draft-on-sheet, cad-dw-dl-rect, cad-dw-dl-circle]
order: 56
---
# Polygon, Ellipse, Slot and Donut

## Polygon (POL)
Set its **Sides** (6 to start) and **Size By**: **A corner (inscribed)** or **The middle of a side (circumscribed)**. Click the center, then a corner or the middle of a side, or type the radius and press **Enter**. **Radius** rounds its corners and **Offset** grows it.

## Ellipse (EL) and Partial Ellipse
Click the center, the end of one axis, then how wide it is the other way. A **Partial Ellipse** then takes two more clicks: where it starts and where it ends, running counterclockwise.

## Slot
Click the center of one round end, then the other's, then how wide. **Offset** grows it.

## Donut (DO)
Set the **Inside Diameter** (1" to start) and **Outside Diameter** (2"). Each click puts a filled ring there. An inside diameter of 0 makes a filled dot.

## Where they are
{{ui:DRAWING › DRAFT › SHAPES}} (Partial Ellipse, Slot and Donut in the menu) · the keys POL, EL, DO

{{show:dw.dl.polygon}}
