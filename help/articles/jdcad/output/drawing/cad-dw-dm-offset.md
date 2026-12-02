---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.offset, dw.dm.array]
keywords: [offset drafting, parallel line, copy at a distance, through a point, array, rows and columns, polar array, round a center, path array, along a line, along a duct, of, ar, count, fill angle, rotate items]
related: [cad-guide-modify-drafting, cad-dw-dm-move]
order: 64
---
# Offset and Array drafting

## Offset (OF)
- **Numerical**: point at a drafting line, arc, circle or polyline. The copy shows on the side the pointer is. Click to make it. The **Offset** distance starts at 1'.
- **Graphical**: click the drafting, then click a point the copy goes through.
- **Copy** is on to start. Off, the drafting itself moves over.
- The distance is in the units of what you click: real inches on a view, paper inches on the paper.
- Ellipses and splines come out as polylines.

## Array (AR)
Pick the drafting, then set **Type**:
- **Rectangular**: set **Rows**, **Columns**, **Row Spacing** and **Column Spacing**. Columns go to the right and rows go up the paper. The original is one of them. The spacings are in the units of the drafting picked. Press **OK** or **Enter** to make them.
- **Polar**: set **Count** (the original is one of them), **Fill Angle** (360° goes all the way round) and **Rotate Items**. Click the center, then press **OK** or **Enter**.
- **Path**: click a drafting line, arc or polyline, or a duct's center line. **Count** copies go evenly along it from its start to its end, turned to its way with **Align to Path**. The original stays where it was. Press **OK** or **Enter**.

The copies show as you set it up. **Rows** times **Columns** can be 400 at most, and **Count** is held to 2 through 400.

## Where they are
{{ui:DRAWING › DRAFT › MODIFY}} (Array in its menu) · the keys OF, AR

{{show:dw.dm.offset}}
