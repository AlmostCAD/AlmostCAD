---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ductDisconnect]
keywords: [disconnect duct, part, let go, unhook, disconnect on the sheet]
related: [cad-guide-fix-duct-on-sheet, cad-guide-takeoff-disconnect-delete]
order: 38
---
# Disconnect

Parts what is picked on a shop drawing's duct plan from what it is connected to. Nothing is deleted or moved. It is TAKEOFF's [Disconnect](cmd:takeoff.disconnect), working on the sheet.

## How to use it
1. Pick the piece or the duct line on the duct plan.
2. Click **Disconnect**.

## Good to know
- A duct line lets go at both ends. An end lets go of what it is on, a box of its ducts, and a diffuser of its flex (the runout stays).
- It is one step in Undo. The right-click has **Disconnect** too, when what you picked is connected.

## Where it is
{{ui:DRAWING › DUCT › EDIT}} (in the menu) · the right-click

{{show:dw.ductDisconnect}}
