---
program: jdpdf
kind: command
commands: [undo]
keywords: [take back, oops, ctrl z, revert, step back]
related: [pdf-redo, pdf-delete]
order: 10
---
# Undo

Takes back your last change, one step at a time.

## How to use it
1. Press {{key:Ctrl+Z}}, or click the undo arrow on the quick bar (beside File).
2. Press it again to go back further.

## What it covers
Drawing, moving, reshaping, deleting or editing a markup; changing a property; setting a scale or a scale zone; rotating, inserting, deleting, cropping or moving pages; importing markups; typing into a form field. A change made of several small moves, like dragging a markup or typing in a text box, is taken back in one step.

## Tips
- The button is grayed when there is nothing to undo.
- Undo goes with the file you are in. Each open file has its own history.
- Saving does not clear the history. You can still undo after saving, then save again.
- To go forward again, use [Redo](cmd:redo).

## Where it is
{{ui:Quick bar}} · key {{key:Ctrl+Z}} · also {{key:Ctrl+Shift+Z is Redo}}

{{show:undo}}
