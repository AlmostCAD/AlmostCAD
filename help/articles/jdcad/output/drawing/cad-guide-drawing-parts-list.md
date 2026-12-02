---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [parts list, BOM, bill of materials, balloons, item numbers, part numbers, materials list, qty, quantity, auto balloon]
related: [cad-dw-table, cad-dw-balloon, cad-dw-autoballoon, cad-guide-shop-drawings]
order: 5
---
# Parts list and balloons

A parts list names every part on the sheet and says how many. Balloons tie a part in a view to its line in the list.

## Add a parts list
1. Click [Parts List](cmd:dw.table).
2. Pick the **Columns**:
   - **ITEM / QTY / DESCRIPTION / MATERIAL** for steel frames, plates and hardware.
   - **ITEM / QTY / PART NAME** for sheet metal and duct.
3. Change the **Title** if you want. It starts as PARTS LIST.
4. Click near the title block to dock the list just above it, or click anywhere else to place its top-left corner. Click **OK** to drop it at the title block.

A docked list grows upward as parts are added. The New Drawing from Design box can also add a list for you.

## What is in the list
- Steel frame members and plates are grouped like the cut list. Identical pieces are one line with a quantity.
- Duct fittings are grouped when they are identical.
- Sheet metal parts show their gage.
- Any other body is listed by its name. Identical bodies whose names differ only by " (2)", " (3)" are one line, and so are bodies with the same Part Number (right-click a body › **Properties**). See [Bill of Materials](help:cad-bom).
- When a body has a Part Number, the list gets a **PART NUMBER** column after the description.
- Hardware from the library comes last.
- A description too long for its column wraps onto more lines in that column, and its row grows taller. A docked list grows upward, so it still clears the title block. The same shows in a PDF and a DXF.
- Item numbers run frames, then duct, then sheet metal, then other bodies, then hardware.
- A part's own sheet lists only the parts on that sheet.

Lengths are rounded to **Parts list lengths** in [Document Settings](cmd:dw.settings): 1/16 to start.

## Add balloons
**One at a time**
1. Click [Balloon](cmd:dw.balloon) or press {{key:B}}.
2. Click the part in a view.
3. Click where the balloon goes.

**All at once**
1. Click [Auto Balloon](cmd:dw.autoBalloon) and click the view.
2. Balloons appear around the view for every part you can see, spread so they do not crowd.

The number in a balloon is the part's item number in the list. To show a different number, select the balloon, use [Edit](cmd:drawing.editItem) and type it in **Override**.

## Change the list
Select it and use [Edit](cmd:drawing.editItem) to change its Columns or Title. Delete it with {{key:Del}}.

## Tips
- Balloon from the biggest views first. Auto Balloon skips a part that already has a balloon in that view.
- When a part is added or removed in the design, the list changes with it. See [what follows a design change](help:cad-guide-drawing-design-change).
- If there are no parts on the sheet, you get "No parts to list".
