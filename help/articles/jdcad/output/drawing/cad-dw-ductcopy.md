---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ductCopy, dw.ductPaste]
keywords: [copy duct, paste duct, ctrl+c, ctrl+v, duplicate a duct line, copy on the sheet]
related: [cad-guide-draw-duct-on-sheet, cad-guide-fix-duct-on-sheet]
order: 40
---
# Copy Duct and Paste Duct

Copy duct lines on a shop drawing's duct plan and put the copies where you point. They are TAKEOFF's Copy and Paste, working on the sheet.

## How to use them
1. Pick a piece of the duct line, then click **Copy Duct** or press **Ctrl+C**. A fitting picked copies its whole line.
2. Point where the copy goes, then click **Paste Duct** or press **Ctrl+V**. The copy follows the pointer over the plan.
3. Click to put it there. **Enter** puts it where it is. **Esc** stops.

## Good to know
- The copies come in unconnected: drag their ends onto a duct.
- What you copy in TAKEOFF pastes on the sheet, and the other way round.
- Each paste is one step in Undo.

## Where they are
{{ui:DRAWING › DUCT › EDIT}} (in the menu) · Ctrl+C, Ctrl+V · the right-click

{{show:dw.ductCopy}}
