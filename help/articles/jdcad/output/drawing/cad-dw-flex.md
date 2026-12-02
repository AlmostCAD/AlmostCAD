---
program: jdcad
area: DRAWING
kind: command
commands: [dw.flex]
keywords: [flex duct, flex, fd, flex to diffuser, runout, feed an air device, flex on the sheet]
related: [cad-guide-draw-duct-on-sheet, cad-dw-airdevice, cad-takeoff-flex]
order: 33
---
# Flex Duct

Runs flex from a duct to a diffuser or grille on a shop drawing's duct plan. It is TAKEOFF's [Flex](cmd:takeoff.flex), working on the sheet. Its keys are FD.

## How to use it
1. Pick the diffuser or grille, then click **Flex Duct** or type **FD**. Or start it with nothing picked and click the diffuser or grille.
2. Click the duct it comes off: a straight, or near a duct's end. A line from the air device shows where the flex would go.
3. The flex is made, and the air device is picked.

## Good to know
- A click on something else says "Click a diffuser or a grille", or "Click on a duct (a straight, or near its end)".
- A picked air device with nothing feeding it shows an orange +. Click it to start Flex too, or drag it onto a duct.
- **Esc** stops. The flex is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › HVAC}} and the EQUIPMENT group's menu · the keys FD · an air device's right-click (Flex to a Duct)

{{show:dw.flex}}
