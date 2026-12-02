---
program: jdcad
area: DRAWING
kind: command
commands: [dw.pin, dw.unpin, takeoff.pin, takeoff.unpin]
keywords: [pin, unpin, pn, up, lock duct, keep in place, pinned]
related: [cad-guide-modify-duct-on-sheet, cad-guide-fix-duct-on-sheet]
order: 50
---
# Pin and Unpin

Keep duct lines, air devices, boxes and units where they are. Their keys on a shop drawing's duct plan are PN and UP.

## How to use them
1. Pick what to keep in place.
2. Click **Pin**, or type **PN**. A blue pin shows on it while it is picked.
3. To let it go, pick it and click **Unpin**, or type **UP**.

## What a pin does
A change that would move, turn or delete something pinned is refused, in TAKEOFF and on the sheet: "SA-1 is pinned: unpin it first (Unpin, UP)". Its size and height still change in PROPERTIES.

Pinning and unpinning are each one step in Undo.

## Where they are
{{ui:DRAWING › DUCT › MODIFY}} (in the menu) · {{ui:TAKEOFF › MODIFY › EDIT}} (in the menu) · the keys PN, UP · the right-click

{{show:dw.pin}}
