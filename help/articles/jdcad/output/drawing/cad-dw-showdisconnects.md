---
program: jdcad
area: DRAWING
kind: command
commands: [dw.showDisconnects]
keywords: [show disconnects, open ends, disconnected duct, warning sign, find open ends]
related: [cad-dw-check, cad-guide-fix-duct-on-sheet]
order: 74
---
# Show Disconnects

Marks every open end of the duct plans on the sheet you are looking at with a yellow warning sign. It needs the design's takeoff open in TAKEOFF.

## How to use it
1. Click **Show Disconnects**. A sign shows on each open end. The button stays lit.
2. Cap the end, connect it, or mark it open on purpose in PROPERTIES.
3. Click **Show Disconnects** again to take the signs away.

## Good to know
- An end open on purpose, or a riser standing alone open below, has no sign. Neither has a duct line left out of the takeoff.
- The signs stay, with the check's panel shut too, until you click **Show Disconnects** again.
- The signs are never printed or put in the DXF.
- The [Shop Drawing Check](cmd:dw.check) lists the open ends too, with **Cap It** to fix each one.

## Where it is
{{ui:DRAWING › DUCT › CHECK}}

{{show:dw.showDisconnects}}
