---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.dl.line, dw.dl.pline, dw.dl.rect, dw.dl.circle, dw.dl.region, dw.dl.hatch, dw.dl.mask, dw.dl.symbol, dw.dl.style, dw.dl.color]
keywords: [draft on the sheet, drafting, detail lines, draw lines on a drawing, sketch on the sheet, draw panel, detail panel, line style, line weight, color, chain, offset, radius, shift, snaps, f3, typed length, dl, pl, rec, pol, ci, el, do, po, xl, ray, rp, sk, div, fr, bh, mr, bo, sy, on the view, on the paper, crop, print, dxf]
related: [cad-dw-dl-line, cad-dw-dl-region, cad-dw-dl-symbol, cad-dw-dl-style, cad-guide-draw-duct-on-sheet, cad-guide-modify-drafting, cad-guide-drafting-aids]
order: 7
---
# Draft on the sheet

DRAWING's **DRAFT** tab has the drawing tools for the sheet: lines, polylines, arcs, splines, rectangles, circles, polygons, ellipses, slots, donuts, points, construction lines, reference planes, arrows, double lines, break lines, match lines, insulation, filled regions, hatches, masking regions, boundaries and a gallery of symbols.

## On a view or on the paper
The first click decides where a drawing goes. Clicked over a view (a duct plan, a part's view), it belongs to that view: it moves with the view, and the view's crop cuts it off. Clicked anywhere else, it belongs to the paper. **Draw On** in the tool's window can send it to the paper even over a view.

Lengths you type for something on a view are real lengths: 3' is three feet of the building, drawn to the view's scale. On the paper they are inches of paper. Line weights, dashes, hatch patterns, arrowheads, a break line's zigzag and words are always paper sizes.

## The tool's window
Most tools open a small window with their options:
- **Line Style**: Thin Lines, Medium Lines, Wide Lines, Hidden Lines, Center Lines, Phantom Lines, Dashed Lines or Overhead. The region tools call it **Boundary Line**, and it can be None. Point, Donut, Match Line, Divide and Measure have no line style, and a Reference Plane has neither a style nor a color.
- **Color**: Black, Red, Orange, Green, Cyan, Blue, Magenta, Gray or Light Gray.
- **Draw On**: the view clicked (else the paper), or the paper. Divide and Measure draw on what you click.
- **Chain** (Line): each line starts where the last one ended.
- **Offset** (Line, Polyline, the rectangles, Polygon, Slot, Pick Lines): what is drawn goes that far off the points clicked. Press **Space** to put it on the other side. A closed shape grows by it.
- **Radius**: Line and Polyline round each corner, the rectangles and Polygon get rounded corners, Circle is placed by one click, and the arcs take that radius.

Each tool keeps what you set last time, until you close AlmostCAD. A tool you have not used yet starts with the last Line Style, Color and Draw On you picked.

## Clicking points
- **Snaps**: the pointer catches the ends, middles, centers and quadrants of the drafting, its points, and where lines cross. It also catches a view's own corners, edges and circles (a duct's corner, a wall, a grid line) and, on a duct plan, the duct's center lines. A small mark with its name shows what it caught. **F3** turns the snaps off, and on again, and **Tab** steps to the next snap under the pointer. [Snaps, ORTHO, POLAR and the grid](help:cad-guide-drafting-aids) has them all.
- **Level and plumb cue**: when the line you are drawing runs level (flat across the sheet) it turns red, and when it runs plumb (straight up and down) it turns green. A dashed line of the same color runs on past the pointer to the edge of the sheet in sight, and a small Horizontal or Vertical symbol sits beside the line. It shows when ORTHO, POLAR (at 0° or 90°), Shift, the easing below, an object snap or a tracking line puts the point level or plumb with the last one. A line at any other angle shows none of it. The cue is only on the screen: it is never saved or printed. With **DYN** on (F12), an angle arc and a length dimension show too: the length sits on the dimension and the angle (0° to 180°, on the side the pointer is on) on the arc. Line, Polyline, Double Line, Insulation, Construction Line, Ray, Reference Plane, Arrow, Break Line and Match Line have it, and so do the first side of a 3-Point Rectangle and the first leg of a Slot.
- **Shift**: after the first point, the line is held straight across or straight up and down, and the snaps let go while you hold it. Without it, a line within 2° of flat, upright or 45° is eased onto it.
- **A typed length**: after the first point, type a length (10'6", 3', 1/2") and press **Enter**. The point goes that far toward the pointer. Add an angle with < (3'<45). A rectangle takes its width and height (6',3').
- **Enter** ends a line, polyline, spline, double line or insulation. **Esc** ends what is half drawn, and a second Esc ends the tool. **Backspace** takes back the last point.

## The keys
| Keys | Tool | Keys | Tool |
| --- | --- | --- | --- |
| DL | Line | PL | Polyline |
| REC | Rectangle | CI | Circle |
| POL | Polygon | EL | Ellipse |
| DO | Donut | PO | Point |
| XL | Construction Line | RAY | Ray |
| RP | Reference Plane | SK | Freehand |
| DIV | Divide | FR | Filled Region |
| BH | Hatch | MR | Masking Region |
| BO | Boundary | SY | Symbol |

Type the letters one after the other. PO waits a moment in case you are typing POL.

## Change what is drawn
- Click a drafting item to pick it. Ctrl or Shift + click adds to the pick, and a box picks what it takes.
- Drag what is picked to move it. The arrow keys move it a little at a time (hold Shift for bigger steps). **Delete** removes it.
- Right-click it for **Line Style** and **Color**, or use {{ui:DRAWING › DRAFT › STYLE}}.
- Double-click it, or **Edit…** on its right-click, to change its style, color and its own settings: a match line's words, a region's pattern, a symbol's size and angle.
- Each change is one step in Undo.

## Printing and DXF
Drafting prints in the PDF. Reference planes never print. The sheet's DXF has the drafting on layers by line style: DRAFT-THIN, DRAFT-MEDIUM, DRAFT-WIDE, DRAFT-HIDDEN, DRAFT-CENTER, DRAFT-PHANTOM, DRAFT-DASHED and DRAFT-OVERHEAD. Match lines go on DRAFT-MATCHLINE, fills on DRAFT-FILL, hatch lines on DRAFT-HATCH, masking regions on DRAFT-MASK, and words on DRAFT-TEXT. A color comes along with its line. A masking region goes in as a white fill drawn over the views.

## Where it is
{{ui:DRAWING › DRAFT}}

{{show:dw.dl.line}}
