---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ductFitting]
keywords: [duct fitting, add fitting, df, elbow on the sheet, tee on the sheet, tap, transition, offset, cap, riser, drop, fitting gallery]
related: [cad-guide-draw-duct-on-sheet, cad-guide-takeoff-add-fitting, cad-dw-fit-tools]
order: 32
---
# Duct Fitting

Places a fitting of the takeoff on a shop drawing's duct plan, connected where you point. It is TAKEOFF's [Add Fitting](cmd:takeoff.addFitting), working on the sheet. Its keys are DF.

## How to use it
1. Click **Duct Fitting**, or type **DF**. Its window opens with the fittings to pick from.
2. Pick the fitting.
3. Point where it goes: an elbow on an open end, a tap, a tee or a Y, a transition, an offset or a damper on a straight, a cap, a riser or a drop on an end. What it would make is drawn in orange.
4. Click to place it. It is connected to the duct there.

## Good to know
- The window and the clicks are the same as TAKEOFF's: see [Add a fitting](help:cad-guide-takeoff-add-fitting).
- To place one fitting by its own tool, use the RECT and ROUND tools on the DUCT tab: see [The fitting tools on the sheet](help:cad-dw-fit-tools).
- Each fitting placed is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › HVAC}} · the keys DF · the plan's right-click

{{show:dw.ductFitting}}
