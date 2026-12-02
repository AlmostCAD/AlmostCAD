---
program: jdvector
area: Edit menu
kind: command
commands: [edit.delete]
keywords: [delete, remove, erase, del key, backspace]
related: [vec-guide-selection, vec-edit-undo]
order: 360
---
# Delete

Removes what is selected. What goes depends on whether whole objects or anchor points are selected.

## How to use it
1. Select the objects, or the anchor points with the Direct Selection tool.
2. Press {{key:Del}} or {{key:Backspace}}, or pick Delete from the Edit menu.

## Tips
- Whole objects selected: the objects go.
- Anchor points selected: the points go and so do the segments touching them. The path is left with a gap, so a closed path opens. The Delete Anchor Point tool is different: it closes the gap over the point.
- A segment selected alone goes by itself and its two points stay as ends.
- It is grayed out when nothing is selected. It is one undo step.

## Where it is
{{ui:Edit › Delete}} · key {{key:Del}}

{{show:edit.delete}}
