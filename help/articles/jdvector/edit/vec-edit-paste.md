---
program: jdvector
area: Edit menu
kind: command
commands: [edit.paste]
keywords: [paste, ctrl v, clipboard, drop in]
related: [vec-edit-pasteinplace, vec-edit-copy]
order: 340
---
# Paste

Puts what you copied into the drawing, with its middle at the middle of the window.

## How to use it
1. Press {{key:Ctrl+V}}, or pick Paste from the Edit menu.

## Tips
- It is one undo step named Paste, and it is never grayed out.
- It also takes an SVG copied from another program. Anything it cannot draw is listed in a window headed **Pasted with warnings**.
- If the clipboard holds words, a toast says "The clipboard holds text, not a drawing".
- If there is nothing at all, it says "There is nothing to paste. Copy or cut something first".
- To keep the objects exactly where they were, use [Paste in Place](cmd:edit.pasteInPlace).

## Where it is
{{ui:Edit › Paste}} · key {{key:Ctrl+V}}

{{show:edit.paste}}
