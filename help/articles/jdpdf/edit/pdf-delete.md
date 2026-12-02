---
program: jdpdf
area: MARKUP
kind: command
commands: [delete]
keywords: [remove markup, erase selected, del, backspace]
related: [pdf-eraser, pdf-lock, pdf-undo]
order: 12
---
# Delete

Deletes the markups you have selected.

## How to use it
1. Pick the Select tool ({{key:V}}) and click a markup. Ctrl+click to add more, or drag a box round several.
2. Press {{key:Del}} (Backspace works too), or click the **Delete** button on the MARKUP tab.

## Tips
- **Locked** markups are skipped. [Unlock](cmd:unlock) them first.
- The button is grayed until something is selected.
- Markups made in other PDF programs are not selected on the page. Delete them with the trash button on their row in the Markups list, under "From other programs".
- To rub out markups by dragging over them, use the [Eraser](cmd:eraser).
- Undo brings a deleted markup back.

## Where it is
{{ui:MARKUP › EDIT}} · key {{key:Del}}

{{show:delete}}
