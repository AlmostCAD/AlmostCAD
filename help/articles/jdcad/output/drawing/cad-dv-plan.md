---
program: jdcad
area: DRAWING
kind: command
commands: [dv.plan]
keywords: [duct plan view, plan view of takeoff, place duct plan, ductwork plan, takeoff on a sheet, double line duct, single line duct, detail level]
related: [cad-guide-shop-drawings-takeoff, cad-guide-duct-labels, cad-drawing-newshop, cad-dw-crop, cad-drawing-edititem, cad-dw-detaillevel]
order: 26
---
# Duct Plan View

Places the takeoff in plan on the open sheet: every piece double-line to scale, over the architecture of the sheet it was taken off.

## How to use it
1. Open a drawing sheet. The design needs a takeoff with something built.
2. Click **Duct Plan View**. The hint says "Click where the duct plan goes (Edit View crops it, sets its scale and background)".
3. Move the pointer. The plan follows it.
4. Click to place it.

## What it starts with
- The scale of the drawing's other duct plans. A drawing with none takes the biggest of 1/2", 3/8", 1/4", 3/16" and 1/8" = 1'-0" at which the whole takeoff fits the sheet.
- The whole takeoff with 5 ft of the plan round it.
- The takeoff's sheet behind it, its duct left out.
- Its labels: piece numbers, lengths, sizes, heights, fittings and air devices. See [Duct labels](help:cad-guide-duct-labels).
- Detail Level **Medium**: the duct double line. **Coarse** draws it single line, and **Fine** adds a lined duct's liner. See [Detail Level](help:cad-dw-detaillevel).

Double-click it where there is no duct to change its scale, detail level, background and label in [Edit](cmd:drawing.editItem). [Crop Duct Plan](cmd:dw.crop) shows part of it.

Click a piece of duct on it to pick it and change it right there: see [Fix duct on the sheet](help:cad-guide-fix-duct-on-sheet).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}} (in the group's menu)

{{show:dv.plan}}
