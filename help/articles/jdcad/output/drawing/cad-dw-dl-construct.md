---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dl.point, dw.dl.xline, dw.dl.ray, dw.dl.refplane, dw.dl.divide, dw.dl.measure]
keywords: [point, po, construction line, xline, xl, ray, reference plane, rp, never prints, divide, div, measure, points along a line, equal parts, every so far]
related: [cad-guide-draft-on-sheet, cad-dw-dl-line]
order: 57
---
# Points, construction lines, reference planes, Divide and Measure

## Point (PO)
Each click puts a point mark there. **Looks Like**: A cross, A dot, An X, or A circle with a cross.

## Construction Line (XL) and Ray (RAY)
Click a point. Then each click makes one more line through that point, at the angle you clicked. A construction line runs right across the sheet both ways. A ray runs from the point out to the sheet's edge. **Backspace** picks a new point. Both print.

## Reference Plane (RP)
Click its two ends. It is drawn green and dashed and never prints or goes in the DXF. Give it a **Name** if you like, and it is written at its end.

## Divide (DIV) and Measure
- **Divide**: set the **Parts** (4 to start), then click a drafting line, arc, circle or polyline. Points go where it splits into that many equal parts.
- **Measure**: set **Every** (4' to start), then click a drafting line or curve near the end to measure from. A point goes every that length along it.

## Where they are
{{ui:DRAWING › DRAFT › CONSTRUCT}} (Ray, Divide and Measure in the menu) · the keys PO, XL, RAY, RP, DIV

{{show:dw.dl.xline}}
