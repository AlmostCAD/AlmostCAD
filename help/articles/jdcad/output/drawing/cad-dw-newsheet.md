---
program: jdcad
area: DRAWING
kind: command
commands: [dw.newSheet]
keywords: [add sheet, new page, second sheet, add page, sheet strip, page]
related: [cad-dw-dividersheet, cad-guide-shop-drawings, cad-drawing-titleblock]
order: 200
---
# New Sheet

New Sheet adds an empty sheet at the end of the drawing, so you can lay out another part or detail.

## How to use it
1. Click **New Sheet**. You can also click the **+** at the end of the sheet strip along the bottom.
2. The new sheet opens. It is named Sheet 2, Sheet 3 and so on.
3. Add views with [Base View](cmd:dv.base) or one of the other view commands.

A new sheet uses the drawing's paper size and settings, and its title block starts from the drawing's fields. SHEET in the title block counts all the sheets, like 2/3.

## Working with sheets
Right-click a sheet in the strip, or double-click it to rename:
- **Rename**
- **Move Left** and **Move Right**
- **Delete Sheet** (grayed when it is the only sheet)

Use the small arrow at the end of the strip to switch between pictures and plain tabs.

## Tips
- To make a sheet with views already laid out for a part, use File > New Drawing from Design. It adds a sheet to the design's drawing. See [shop drawings](help:cad-guide-shop-drawings).
- A divider sheet is a separate command: [Divider Sheet](cmd:dw.dividerSheet).

## Where it is
{{ui:DRAWING › DRAWING › SHEET}}

{{show:dw.newSheet}}
