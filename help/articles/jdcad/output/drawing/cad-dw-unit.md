---
program: jdcad
area: DRAWING
kind: command
commands: [dw.unit]
keywords: [unit, mechanical equipment, me, fan coil, unit ventilator, air handler, rooftop unit, exhaust fan, put in a unit, unit on the sheet]
related: [cad-guide-draw-duct-on-sheet, cad-dw-airdevice, cad-dw-duct]
order: 35
---
# Unit

Puts in a unit the takeoff does not have, on a shop drawing's duct plan: a fan coil, a unit ventilator, an air handler, a fan and more. It is TAKEOFF's [Unit](cmd:takeoff.unit), working on the sheet. Its keys are ME.

## How to use it
1. Click **Unit**, or type **ME**. Its window opens.
2. Pick its **Kind**. Type its **Tag** and its **Size**: length x width x height in inches, or blank for its kind's size. Pick which way it **Lies**: 0°, 45°, 90° or 135°. Type its **CFM**, or leave it blank for its schedule's.
3. Click where its middle is.
4. Click again for more. **OK** or **Esc** ends it.

## Good to know
- Draw duct from its ends, or drag a duct's open end onto them, to connect it.
- Each unit is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › EQUIPMENT}} (and the HVAC menu) · the keys ME · the plan's right-click

{{show:dw.unit}}
