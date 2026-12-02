---
program: jdcad
area: DRAWING
kind: command
commands: [dw.delete]
keywords: [remove view, erase, delete dimension, delete sheet item, trash]
related: [cad-drawing-edititem, cad-guide-shop-drawings]
order: 110
---
# Delete

Delete removes what is selected on the sheet: views, dimensions, notes, balloons, parts lists and marks.

## How to use it
1. Click the item. Hold {{key:Shift}} or {{key:Ctrl}} to pick more than one, or drag a box.
2. Click **Delete**, or press {{key:Del}}. You can also right-click and choose **Delete**.

## Views that hang off other views
Views depend on each other. A projected, section or detail view needs its parent. If you delete a parent, AlmostCAD asks first, naming the views that depend on it: "... depends on the selected view and will be deleted too." Click **Delete** to remove them all or **Cancel** to keep everything.

Deleting a view also removes the dimensions, balloons, notes and marks that belong to it.

## Tips
- {{key:Ctrl+Z}} brings it back. Drawing changes are normal undo steps and never rebuild the model.
- To delete a whole sheet, right-click its picture in the sheet strip and choose **Delete Sheet**. You can not delete the last sheet.
- To delete a whole drawing, right-click it in the browser's Drawings folder and choose **Delete Drawing**.

## Where it is
{{ui:DRAWING › DRAWING › MODIFY}} · key {{key:Del}}

{{show:dw.delete}}
