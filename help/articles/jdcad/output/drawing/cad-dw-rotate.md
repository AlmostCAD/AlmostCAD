---
program: jdcad
area: DRAWING
kind: command
commands: [dw.rotate]
keywords: [rotate duct, turn duct, ro, angle, rotate about a point, center of rotation]
related: [cad-guide-modify-duct-on-sheet, cad-dw-move]
order: 43
---
# Rotate

Turns what is picked on a shop drawing's duct plan. Its keys are RO.

## How to use it
1. Pick what to turn. Click **Rotate**, or type **RO**. It turns about the middle of what is picked.
2. To turn it about another point, point there and press **Space**.
3. Click where the angle starts, then where it ends. Turns go in 15° steps; hold **Shift** for any angle.

Or type the angle and press **Enter**: 90 turns it counter-clockwise, -90 clockwise.

## Good to know
- An elbow picked alone turns the duct after it round its corner. A tap picked alone swings its branch.
- A tee stays where its ducts meet.
- It is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › MODIFY}} · the keys RO · the right-click

{{show:dw.rotate}}
