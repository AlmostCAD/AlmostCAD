---
program: jdcad
area: DRAWING
kind: command
commands: [dw.createSimilar]
keywords: [create similar, cs, another like it, same size, same type]
related: [cad-guide-modify-duct-on-sheet, cad-dw-duct, cad-dw-airdevice, cad-dw-unit]
order: 49
---
# Create Similar

Starts the tool that makes another of what is picked, at its size, type and system. Its keys are CS.

## How to use it
1. Pick a duct, an air device or a unit on a shop drawing's duct plan.
2. Click **Create Similar**, or type **CS**.

## What starts
- A duct: [Duct](cmd:dw.duct), at the duct's size and system.
- An air device: [Air Device](cmd:dw.airDevice), at its type and system.
- A unit: [Unit](cmd:dw.unit), at its kind and size.

A box comes from the takeoff: Create Similar does not make one.

## Where it is
{{ui:DRAWING › DUCT › MODIFY}} (in the menu) · the keys CS · the right-click

{{show:dw.createSimilar}}
