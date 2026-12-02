---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.measure, dw.dm.measureAngle, dw.dm.measureArea, dw.dm.measureObject]
keywords: [measure, distance, dist, di, how far, angle, area, aa, square feet, perimeter, length of a line, radius, diameter, real feet, to scale, copy the result]
related: [cad-guide-modify-drafting, cad-guide-drafting-aids, cad-dw-dl-construct]
order: 71
---
# Measure

**Measure (DI)** reads the sheet in real feet on a view: an inch of paper on a 1/4" = 1'-0" plan reads 4'-0". On the bare paper it reads paper inches and says so. Pick what to measure in **Measure**:

- **Distance**: click points. Each leg shows its length on the sheet. A leg that is level turns red and one that is plumb turns green, with the Horizontal or Vertical symbol beside it. The window shows the last leg, the total, how far right or left and up or down, and its angle. **Enter** starts again.
- **Angle**: click a point on one leg, the corner, then a point on the other leg. The window shows the angle, and the other way round.
- **Area (AA)**: click round the area. It reads after the third point, in square feet on a view, with its perimeter. **Enter** closes it and starts again. With **Pick Inside** (it shows for Area), click inside an area closed in by lines instead.
- **An Object's Length**: click a drafting line, arc or circle, a duct's center line, or any line of a view. Arcs and circles show their radius and diameter too.

The snaps help you click exact points. **Copy the Result** puts the words on the clipboard. Measure draws nothing on the sheet.

## Where it is
{{ui:DRAWING › DRAFT › MEASURE}} (Angle, Area and Object in its menu) · the keys DI, AA

{{show:dw.dm.measure}}
