---
program: jdpdf
area: MARKUP
kind: command
commands: [eraser]
keywords: [rub out, delete by dragging, wipe]
related: [pdf-delete, pdf-undo]
order: 30
---
# Eraser

Rubs out markups by dragging over them.

## How to use it
1. Press {{key:Shift+E}}.
2. Hold the mouse button and drag across the markups you want gone. Each one the pointer touches is deleted.
3. Let go. The whole stroke is one step, so a single {{key:Ctrl+Z}} brings everything back.

## Tips
- Locked markups are skipped.
- It erases markups, never the drawing underneath.
- It only touches markups made in AlmostPDF. Markups from other programs are deleted from the Markups list.
- For one markup, selecting it and pressing {{key:Del}} is quicker.

## Where it is
{{ui:MARKUP › DRAW}} · key {{key:Shift+E}}

{{show:eraser}}
