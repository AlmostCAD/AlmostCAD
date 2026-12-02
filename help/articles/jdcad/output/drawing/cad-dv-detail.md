---
program: jdcad
area: DRAWING
kind: command
commands: [dv.detail]
keywords: [enlarged view, zoom view, magnify, close up, circle detail, detail A]
related: [cad-dv-section, cad-dv-base, cad-guide-drawing-views]
order: 40
---
# Detail View

Detail View makes an enlarged round view of a small part of another view. Use it for a seam, a corner or a hole pattern that is too small to read.

## How to use it
1. Click **Detail View**. Click the view you want to enlarge. Or right-click the view and choose **Detail View**.
2. Click the center of the area to enlarge. It snaps to points.
3. Click to set the size of the circle.
4. Click where the detail view should sit.

The detail is named DETAIL A, then B and so on. A circle with the same letter is drawn on the parent view.

## Scale
AlmostCAD picks the detail's scale: twice the parent's scale to start, and 4 or 8 times when the circle is small. Change it later with [Edit](cmd:drawing.editItem) and type a scale like 1:2 or 3/4" = 1'-0". Untick **Scale under label** there to take the SCALE line off and keep the label.

## Tips
- Only the part inside the circle shows.
- You can not make a detail of a detail.
- Dimension the detail with [Dimension](cmd:dw.dim).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}

{{show:dv.detail}}
