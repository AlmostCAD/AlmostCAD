---
program: jdcad
area: DRAWING
kind: command
commands: [drawing.editItem]
keywords: [dimension offset, text position, change view, modify, properties, change scale, change label, edit dimension, edit note, edit balloon, edit text, piece number, retype duct label]
related: [cad-dw-delete, cad-dw-dim, cad-dv-base, cad-dw-table]
order: 100
---
# Edit

Edit opens the box for whatever you picked on the sheet: a view, a dimension, a note, a balloon, a parts list or a duct label.

## How to use it
1. Click the item on the sheet.
2. Click **Edit**. You can also double-click the item, or right-click it and choose **Edit…**.
3. Change what you need and click **OK**.

With nothing selected you get "Select something on the sheet to edit".

## What each box has
| Item | Fields |
| --- | --- |
| View | Orientation (base views), Style, Tangent edges, **Bodies** (the bodies a model view shows, a check box each: see [Hide a body in one view](help:cad-guide-hide-bodies-in-view)), Scale, Rotate and Bend notes (flat patterns), Letter (section and detail views), Label, Show label, Scale under label (the SCALE line under the label, its own switch: on under a section or detail view to start, off under the others). An auxiliary or section view's Scale box is its own: leave it blank to follow its parent's scale, or type one like 1:48. A section view also has **In line with parent**: untick it to drag the section anywhere on the sheet (a removed section); tick it to slide it back onto its line. A duct flat pattern view also has **Refresh from AlmostCAM**. A duct plan has Scale, **Detail Level** (Coarse single line, Medium double line, or Fine with a lined duct's liner), **Background** (the takeoff's sheet, the background sheet or none), **Show** (which parts of the background), **Shows** (the whole takeoff or the cropped part, with **Crop…** and **Whole Takeoff**), **Match lines** when it has them, **Labels** (on or off, and **Show the hidden** when some are hidden), **Hangers** (not shown, shown, or shown with each one's rod length; see [Show Hangers](cmd:dw.hangersShow)), Label, Show label and Scale under label. |
| Dimension | Override, Suffix, Linear Precision, Units, Direction, Angular Precision. A length also has Offset, Text Position and Arrows, an ordinate Measure, and an arc length Arc Length Symbol. |
| Text or leader note | The text, Size, Colour, Align, Bold. |
| Balloon | Override: the item number to show instead of the parts list's. |
| Parts list | Columns, Title. |
| Duct label | A piece's number: **Number**, the number the sheet, the shop and AlmostCAM know the piece by. Any other label: **Says**, its words, with **Reset to the Takeoff's**. See [Duct labels](help:cad-guide-duct-labels). |

A projected or section view shows its scale as "from the parent view". Change the parent's scale to change it. An auxiliary view follows its parent's scale until you type its own.

## Dimension fields
- **Override** replaces the measured number with your text. Leave it blank to follow the design.
- **Suffix** adds text after the number, like TYP.
- **Linear Precision** and **Units** start on **Document**, meaning the drawing's setting. Pick a value to give just this dimension its own.
- **Direction** is Horizontal, Vertical or Aligned.
- **Offset** (a length) is how far the dimension line stands out from what it measures, in inches on the paper: from its two points and the view's lines between them. It shows the offset it has now. Type an exact one, like 3/4 or 0.75. Anything that is no length keeps the box open with "Offset: type a length in inches (3/4 or 0.75)".
- **Text Position** (a length) is where its number goes. **Automatic** puts it in the middle when it fits, and on a dimension too short for it, past an end or over the line, whichever is clear of the other dimensions. **Centered** puts it in the middle. **Before** and **After** put it past the dimension's start or end, **Over the Line** over the line with a short leader, and **On a Leader** off the line on a leader (drag the number where it goes). **Where Dragged** shows when you slid the number with its grip.
- **Arrows** (a length): **Automatic** puts them inside when the number and arrows fit, else outside. **Inside** and **Outside** keep them there; with them outside the number stays between the extension lines.
- **Measure** (an ordinate) is Across (X) or Up and Down (Y).
- **Arc Length Symbol** (an arc length) puts the arc mark Before the number, Above it, or None.

To put a dimension back on the document's setting, right-click it and choose **Restore**.

## Tips
- Typing a scale: use 1:12 or 3/4" = 1'-0". Anything else gives "Scale: use 1:12 or 3/4" = 1'-0"".
- Double-click the title block to edit it. See [Title Block](cmd:drawing.titleBlock).

## Where it is
{{ui:DRAWING › DRAWING › MODIFY}}

{{show:drawing.editItem}}
