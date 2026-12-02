---
program: jdcad
area: DRAWING
kind: command
commands: [dw.autoBalloon]
keywords: [balloon all, number all parts, auto number, automatic balloons, bubbles]
related: [cad-dw-balloon, cad-dw-table, cad-guide-drawing-parts-list]
order: 190
---
# Auto Balloon

Auto Balloon puts a balloon on every part in a view, in one click.

## How to use it
1. Click **Auto Balloon**, then click the view. Or right-click the view and choose **Auto Balloon**.
2. The balloons appear around the view, each with a line to its part. A message says how many were added.

## How it works
- It works on base and projected views.
- It balloons each item number in the view once. If that number already has a balloon on the view, it is skipped.
- Balloons sit on a ring around the view and are spread apart so they do not crowd each other.
- Each balloon keeps clear of the other views on the sheet, the title block, the parts list, notes, dimensions and the balloons already there. When the spot nearest its part is taken, it moves along the ring or further out. Its line to the part is kept off the other views, the dimensions and the view labels when there is a way round. Two balloons whose lines would cross trade places, so no lines cross.
- If every part already has a balloon you get "Every part in that view already has a balloon".

## Tips
- Move or delete the ones you do not like. Each balloon is its own item. Use [Delete](cmd:dw.delete) or drag them.
- Change a number with [Edit](cmd:drawing.editItem).
- Place a [parts list](cmd:dw.table) too, so the numbers mean something to the shop.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}

{{show:dw.autoBalloon}}
