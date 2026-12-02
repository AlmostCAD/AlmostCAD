---
program: jdcad
area: DRAWING
kind: command
commands: [dw.array]
keywords: [array, row of copies, ar, diffusers in a row, linear array]
related: [cad-guide-modify-duct-on-sheet, cad-dw-move, cad-dw-offset]
order: 47
---
# Array

Copies the duct lines and air devices picked in a row, on a shop drawing's duct plan. Its keys are AR.

## How to use it
1. Pick duct lines (a piece picked takes its whole line) and air devices. Click **Array**, or type **AR**.
2. In the **ARRAY** window, type the **Number**: how many in all, the first one too (2 to 200).
3. Pick **Move To**: **Second (how far apart)** or **Last (the whole row)**.
4. Click a point, then where the second (or the last) goes. Or type how far after the first click.

## Good to know
- The copies of air devices have the same type, CFM and system. Nothing feeds them yet.
- The whole row is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › MODIFY}} · the keys AR

{{show:dw.array}}
