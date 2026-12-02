---
program: jdvector
area: Edit menu
kind: command
commands: [edit.undo]
keywords: [take back, ctrl z, oops, step back]
related: [vec-guide-selection, vec-edit-redo]
order: 300
---
# Undo

Takes back the last change you made to the drawing.

## How to use it
1. Press {{key:Ctrl+Z}}, or pick Undo from the Edit menu.

## Tips
- The menu names the step, like "Undo Paste", so you can see what it will take back.
- It is grayed out with "Nothing to undo" when there is nothing to take back.
- If you are in the middle of a drag or a shape, Undo cancels that first.
- Every command is one undo step. To put a change back, use [Redo](cmd:edit.redo).

## Where it is
{{ui:Edit › Undo}} · key {{key:Ctrl+Z}}

{{show:edit.undo}}
