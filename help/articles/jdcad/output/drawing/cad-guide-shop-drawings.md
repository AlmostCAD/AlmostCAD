---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [shop drawing, make a drawing, fab drawing, drawing package, sheet strip, sheets, one drawing per design, ANSI B, 17x11, submittal drawing, layout sheet]
related: [cad-guide-drawing-views, cad-guide-drawing-dimensions, cad-guide-drawing-title-block, cad-guide-drawing-parts-list, cad-guide-drawing-export, cad-guide-drawing-design-change, cad-dw-newsheet]
order: 1
---
# Make a shop drawing

A shop drawing in AlmostCAD comes from the design itself. You do not draw lines. You place views of the model, add sizes, a parts list and a title block, and print it. When the design changes, the drawing follows.

## One drawing per design
A design has one drawing. A drawing has one or more **sheets**, each 17 x 11 (ANSI B) unless you change it. The first drawing is named "Design name Drawing". If you make a drawing for a single part, it becomes a new sheet in that same drawing, named after the part. An older design that had a drawing per part opens with them combined into one drawing with a sheet for each.

## Start the drawing
1. Open the design in DESIGN. Select the bodies you want to draw, or select nothing to draw everything that is visible.
2. Choose **File > New Drawing from Design**. A NEW DRAWING FROM DESIGN box opens.
3. Fill it in:
   - **Add to**: shows only when the design already has a drawing. Pick it to add a sheet, or "A new drawing".
   - **Name**: the drawing's name, or the new sheet's.
   - **Contents**: **All visible bodies (follows the design)** or **Selected bodies**.
   - **Base view**: Front, Top, Right, and so on.
   - **Projected**: tick **Top**, **Side** and **Iso** for the views to hang off it.
   - **Style**: visible and hidden edges, or visible edges only.
   - **Scale form** and **Dimensions**: ratio or architectural, and bare numbers or "in" after them (not shown when adding a sheet).
   - **Project**, **Title**, **Heading**: the words for the title block.
   - **Parts list on the sheet**: ticks itself when the design has more than one body.
4. Click **OK**. The DRAWING workspace opens with the views laid out, third-angle, at a scale that fits. A small picture in the box shows the layout.

If the design has no bodies you get "The design has no bodies to draw yet".

## Work on the sheet
- Add more views with [Base View](cmd:dv.base), [Projected View](cmd:dv.projected), [Section View](cmd:dv.section) and [Detail View](cmd:dv.detail). See [views](help:cad-guide-drawing-views).
- Put sizes on with [Dimension](cmd:dw.dim). See [dimensions](help:cad-guide-drawing-dimensions).
- Add notes with [Text](cmd:dw.text) and [Leader](cmd:dw.leader).
- Add a [parts list](help:cad-guide-drawing-parts-list) and balloons.
- Fill in the [title block](help:cad-guide-drawing-title-block).
- Click, drag and double-click: click picks, drag moves, double-click edits. Arrow keys nudge the picked item (1/16" each press, 1/4" with {{key:Shift}}). The middle button pans, the wheel zooms and {{key:F6}} fits the sheet.

## The sheet strip
Along the bottom is the sheet strip: a picture of every sheet.
1. Click a picture to open that sheet.
2. Double-click it to rename it.
3. Right-click it for **Rename**, **Move Left**, **Move Right** and **Delete Sheet**.
4. Click **+** at the end for [New Sheet](cmd:dw.newSheet).
5. Click the small arrow at the right to swap the pictures for plain tabs. The choice is remembered.
6. Click the button at the far left (the component icon) to go back to the design.

The pictures redraw themselves a few at a time after a change.

## Finish
Print or send it with [Export PDF…](cmd:dw.exportPdf), or take a sheet to another CAD program with [Export Sheet DXF…](cmd:dw.exportDxf). See [printing and exporting](help:cad-guide-drawing-export).

## Opening a drawing again
Open the design, then use **File > Open Drawing**, or double-click it in the browser's Drawings folder. The folder also has Rename and Delete Drawing on its right-click menu.

Drawing changes are normal undo steps, and they never rebuild the model. A new drawing from the File menu is [New Drawing from Design](cmd:drawing.new).
