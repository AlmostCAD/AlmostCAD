---
program: jductcam
area: Takeoff
kind: reference
commands: []
keywords: [computed, girth per piece, blank each, blanks this item, coil fit, over coil, split, spare, 60 inch coil]
related: [cam-property-grid, cam-troubleshoot-nest, cam-flat-patterns]
order: 32
summary: The read-only COMPUTED box and what its rows tell you.
---
# The COMPUTED box

At the bottom of the property boxes is **COMPUTED**. You cannot type in it. It tells you what the selected item makes.

## The rows

| Row | What it means |
| --- | --- |
| Girth per piece, Panels, Pieces | The wrapped length of one piece, how many panels, and how many pieces. |
| Blank (each) | The size of one flat blank, with the allowances. It reads **Largest blank** when the pieces differ. |
| Blanks this item | How many blanks the item makes: the quantity times the pieces per item. |
| Coil fit | Shows your coil width in the name. The value is **OK** and the spare width, **OK · full coil width (mill edge)**, **OVER COIL — SPLIT** (SPLIT in red), **OVER STOCK — SEE NOTES** or **NOT BUILT — SEE NOTES**. |

Some fittings add rows of their own, such as the panel sizes of a 4-panel build or the Size, Area, Weight and Holes of a custom DXF part.

## Reading Coil fit

1. The blank is cut across the coil, so its girth has to fit the coil width.
2. If it says OK, the blank fits with room to spare.
3. If it says **OVER COIL — SPLIT**, the blank is too wide for the coil. The blank size is also shown in red.
4. If it says **OVER STOCK — SEE NOTES**, the piece is bigger than the sheet or stock you picked. Read the notes under the preview.

The Coil fit row uses the coil width the engine is using, the same one the nest uses. Set it in Shop Standards. See [Nesting on the coil](help:cam-nesting).

When the engine refuses an item, an **Engine** row shows first. It reads **NOT CUT — PICK 4 PANELS OR A SHORTER JOINT**, **NOT CUT — PICK WHERE THE STANDING SEAM GOES** or **REFUSED — NOT CUT**. The preview shows the reason. That item is left out of the nest and the cut programs until you fix it.

What to do about a blank over the coil: see [A job that will not nest](help:cam-troubleshoot-nest).
