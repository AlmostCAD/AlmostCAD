---
program: jdcad
area: DRAWING
kind: command
commands: [dw.airDevice]
keywords: [air device, air terminal, at, diffuser, grille, register, put in a diffuser, missing diffuser, air device on the sheet]
related: [cad-guide-draw-duct-on-sheet, cad-dw-flex, cad-dw-unit]
order: 34
---
# Air Device

Puts in a diffuser or grille the takeoff does not have, on a shop drawing's duct plan. It is TAKEOFF's [Air Device](cmd:takeoff.airDevice), working on the sheet. Its keys are AT.

## How to use it
1. Click **Air Device**, or type **AT**. The **AIR DEVICE** window opens.
2. Pick its **Type** from the air device schedule, or **A grille of no type**. With no type, pick its **System**. Type its **CFM**, or leave it blank.
3. Click where it is in the ceiling. A grille or register clicked on a duct goes on the duct itself. A supply diffuser stays in the ceiling.
4. Click again for more. **OK** or **Esc** ends it.

## Good to know
- **Cancel** in the window takes back the ones you put in.
- Feed it with [Flex Duct](cmd:dw.flex), or draw a duct to it with [Duct](cmd:dw.duct).
- Each one is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › HVAC}} and {{ui:DRAWING › DUCT › EQUIPMENT}} · the keys AT · the plan's right-click

{{show:dw.airDevice}}
