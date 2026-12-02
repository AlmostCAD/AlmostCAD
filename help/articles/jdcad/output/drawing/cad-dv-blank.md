---
program: jdcad
area: DRAWING
kind: command
commands: [dv.blank]
keywords: [duct flat pattern, fitting blank, jductcam blank, layout, pattern, elbow pattern, transition pattern]
related: [cad-dv-flat, cad-guide-drawing-design-change, cad-guide-drawing-views]
order: 60
---
# Duct Flat Patterns View

Duct Flat Patterns View puts the flat blanks of a duct fitting on the sheet, as AlmostCAM makes them. Every notch, seam and connector allowance is the shop's number from AlmostCAM.

## How to use it
1. Make sure AlmostCAM is running.
2. Click **Duct Flat Patterns View**. The DUCT FLAT PATTERNS VIEW box opens.
3. Pick the **Fitting**. The one you selected in DESIGN is picked for you.
4. Set the **Scale** and the **Label**. The label starts as the fitting's name and FLAT PATTERNS.
5. Click on the sheet to place the view, then click **OK**.

The blanks are laid out left to right, with their names and sizes.

## If AlmostCAM is not running
You get "Start AlmostCAM to draw this fitting's flat patterns". Start it and try again.

## Staying current
The blanks are kept in the drawing, so the sheet still shows them when AlmostCAM is off. If the fitting changes and AlmostCAM is running, the blanks are made again by themselves. If AlmostCAM is off, the old blanks stay and the view is flagged in the browser with a warning. To refresh by hand, select the view, use [Edit](cmd:drawing.editItem) and click **Refresh from AlmostCAM**.

## Tips
- "No duct fittings in the design" means the design has no duct fitting to draw.
- For sheet metal parts use [Flat Pattern View](cmd:dv.flat).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}} (in the group's menu)

{{show:dv.blank}}
