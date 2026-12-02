---
program: jdvector
area: Edit menu
kind: command
commands: [edit.copy]
keywords: [copy, duplicate, clipboard, ctrl c]
related: [vec-guide-selection, vec-edit-paste]
order: 330
---
# Copy

Copies the selected objects to the clipboard. The drawing does not change.

## How to use it
1. Select the objects.
2. Press {{key:Ctrl+C}}, or pick Copy from the Edit menu.

## Tips
- It is grayed out when nothing is selected.
- The copy also goes on the system clipboard as SVG, so it pastes into other programs. Pasted back here it keeps everything, even live shapes.
- If the system clipboard cannot be written, a toast says "Copied inside AlmostVector only" and the copy works here only.

## Where it is
{{ui:Edit › Copy}} · key {{key:Ctrl+C}}

{{show:edit.copy}}
