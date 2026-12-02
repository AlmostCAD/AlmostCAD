---
program: jdcad
area: DRAWING
kind: command
commands: [dw.table]
keywords: [parts list, bill of materials, BOM, material list, item list, cut list table, schedule]
related: [cad-guide-drawing-parts-list, cad-dw-balloon, cad-dw-autoballoon]
order: 170
---
# Parts List

Parts List puts a table of the parts on the sheet, numbered by item, with a quantity and a name.

## How to use it
1. Click **Parts List**. The PARTS LIST box opens and tells you how many items there are.
2. Pick the **Columns** and type a **Title** if you want a different one.
3. Click on the sheet to place the table's top-left corner. If you click near the title block, it docks just above it. Or click **OK** to drop it there.

If the sheet shows no parts you get "No parts to list".

## Options
| Option | What it does |
| --- | --- |
| Columns | **ITEM / QTY / DESCRIPTION / MATERIAL** is for steel frames and plates. **ITEM / QTY / PART NAME** is for sheet metal and duct. |
| Title | The heading of the table. It starts as PARTS LIST. |

## What goes in it
The list reads the bodies the sheet shows. Frame members and plates are grouped like the cut list, duct fittings are grouped when they are identical, sheet metal parts show their gage, other bodies are listed by name, and hardware comes last. Item numbers run frames first, then duct, sheet metal, other bodies and hardware. A part's own sheet lists only the parts it shows.

## Tips
- A docked table grows upward from the title block as rows are added.
- Lengths in the list round to the **Parts list lengths** setting in [Document Settings](cmd:dw.settings) (1/16 to start).
- Numbers in [balloons](cmd:dw.balloon) match these item numbers.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}

{{show:dw.table}}
