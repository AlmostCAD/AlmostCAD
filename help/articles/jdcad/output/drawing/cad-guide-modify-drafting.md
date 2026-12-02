---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.dm.move, dw.dm.copy, dw.dm.rotate, dw.dm.trim, dw.dm.offset, dw.dm.fillet]
keywords: [modify drafting, change drafting, edit detail lines, modify panel, move, copy, rotate, mirror, scale, offset, array, trim, extend, break, fillet, chamfer, stretch, lengthen, join, explode, grips, pin, mv, co, ro, mm, dm, re, of, ar, tm, ex, tr, br, sl, fl, cha, len, jo, pe, lw, ma, pn, up, cs]
related: [cad-guide-draft-on-sheet, cad-guide-drafting-aids, cad-dw-dm-move, cad-dw-dm-trim, cad-dw-dm-measure]
order: 8
---
# Modify drafting on the sheet

The **MODIFY** and **TRIM** groups on DRAWING's **DRAFT** tab hold the tools for changing drafting: the lines, arcs, shapes, regions and symbols you drew on the sheet. The duct on a duct plan keeps its own MODIFY tools on the **DUCT** tab.

- **MODIFY**: Move, Copy, Rotate, Mirror, Scale, Align, Offset, Array, Stretch, Lengthen, Match Properties, Linework, Pin, Unpin and Create Similar.
- **TRIM**: Trim, Extend, Trim/Extend Single Element and Multiple Elements, Trim/Extend to Corner, Break, Break at Point, Split with Gap, Fillet, Chamfer, Blend Curve, Join, Explode, Reverse, Overkill and Edit Polyline.

Each group's menu lists all of its tools.

## What a tool works on
- **Move, Copy, Rotate, Mirror, Scale, Array, Join, Explode and Reverse** work on the drafting you pick. Pick it first, or start the tool and pick it then: a click picks an item (a second click lets it go), a window picks several, and **Enter** or **Space** goes on. Drag a window left to right to take what is inside it. Drag it right to left to take what it touches too.
- **Offset, Trim, Extend, Break, Fillet, Chamfer, Lengthen, Align** and the rest work on what you click.
- Drafting on a view and drafting on the paper move together. A move of an inch of paper is 4' on a 1/4" = 1'-0" view.
- Lengths you type are in the units of where you click: real feet and inches on a view, paper inches on the bare paper. For Move, Copy and Stretch, that is where the first point is.

## The keys
The keys the duct uses too (MV, CO, RO, MM, DM, AL, OF, AR, TR, SL, PN, UP and CS) work on the drafting when drafting is picked, or when no duct is picked and the DRAFT tab is up. Otherwise they work on the duct, as before. The rest work on the drafting.

| Keys | Tool | Keys | Tool |
| --- | --- | --- | --- |
| MV | Move | CO | Copy |
| RO | Rotate | MM / DM | Mirror - Pick Axis / Draw Axis |
| RE | Scale | AL | Align |
| OF | Offset | AR | Array |
| TM | Trim | EX | Extend |
| TR | Trim/Extend to Corner | BR | Break |
| SL | Break at Point | FL | Fillet |
| CHA | Chamfer | LEN | Lengthen |
| JO | Join | PE | Edit Polyline |
| LW | Linework | MA | Match Properties |
| PN / UP | Pin / Unpin | CS | Create Similar |
| DI | Measure | AA | Measure Area |

## Grips
Pick a drafting item and its grips show as small blue squares. The one under the pointer turns orange. Drag a grip to change the item: a line's end moves that end and its middle moves the whole line, a circle's quadrants set its radius, and a polyline's points move one by one. While you drag, type a length and press **Enter** to put the grip that far toward the pointer. The snaps, ORTHO, POLAR and Shift work on a grip as they do in a tool. **Esc** leaves it where it was. Each change is one undo step.

## Tab through what is under the pointer
Where two things sit on top of each other, point at them and press **Tab**. The next one lights, and the hint says which (Tab: 2 of 3 - Line). Click to pick it. **Shift+Tab** goes back.

## Pinned drafting
**Pin (PN)** keeps the drafting picked where it is. It is not moved, dragged, reshaped or deleted until you **Unpin (UP)** it. Linework can still give it a line style.

{{show:dw.dm.move}}
