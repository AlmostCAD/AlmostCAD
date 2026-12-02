---
program: jdcad
area: DRAWING
kind: command
commands: [dw.move, dw.copy]
keywords: [move duct, copy duct, mv, co, cc, move from a point to a point, type a distance, copy multiple]
related: [cad-guide-modify-duct-on-sheet, cad-dw-rotate, cad-dw-array]
order: 42
---
# Move and Copy

Move what is picked on a shop drawing's duct plan from a point to a point, or copy it there. Their keys are MV, and CO or CC.

## How to use them
1. Pick what to move or copy. Click **Move** (MV) or **Copy** (CO).
2. Click the point to move from. A duct's end near the pointer is the point.
3. Click where it goes. Turns go in 15° steps and lengths in 1/16"; hold **Shift** for neither. Or type how far after the first click, and press **Enter**.

## Good to know
- Moved, the ducts on it stretch to stay connected. A tee stays where its ducts meet: move a duct on it instead.
- Copy takes duct lines (a piece picked copies its whole line) and air devices. Each click makes another copy. **Enter** or **Esc** ends it.
- A typed distance can take an angle too: **10'<45**.
- Each move or copy is one step in Undo.

## Where they are
{{ui:DRAWING › DUCT › MODIFY}} · the keys MV, CO · the right-click (Move, Copy and Move)

{{show:dw.move}}
