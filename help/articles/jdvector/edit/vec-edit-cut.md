---
program: jdvector
area: Edit menu
kind: command
commands: [edit.cut]
keywords: [cut, move to clipboard, ctrl x]
related: [vec-guide-selection, vec-edit-paste]
order: 320
---
# Cut

Copies the selected objects to the clipboard and takes them out of the drawing.

## How to use it
1. Select the objects.
2. Press {{key:Ctrl+X}}, or pick Cut from the Edit menu.
3. Use [Paste](cmd:edit.paste) to put them back down.

## Tips
- It is grayed out when nothing is selected.
- It is one undo step named Cut.
- The copy also goes on the system clipboard as SVG, so you can paste it into another program.

## Where it is
{{ui:Edit › Cut}} · key {{key:Ctrl+X}}

{{show:edit.cut}}
