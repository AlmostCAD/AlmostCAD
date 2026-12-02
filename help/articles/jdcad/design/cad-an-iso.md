---
program: jdcad
area: DESIGN
kind: command
commands: [an.iso]
keywords: [isocurve, iso lines, u v lines, surface flow]
related: [cad-guide-surfaces, cad-an-zebra, cad-an-curvature]
order: 424
---

# Isocurve Analysis

Isocurve Analysis draws the lines of each face's own surface (constant u and v), cut to the face, so you can see how the surface is laid out.

## How to use it
1. Click **Isocurve Analysis** under **INSPECT** in the SURFACE tab (also in the SOLID tab's INSPECT menu).
2. Click the bodies; the analysis is drawn while the dialog is open.
3. Set the options and click **OK**. It is kept in the browser's **Analysis** folder: its eye hides it, a double-click edits it, its right-click menu deletes it.

## Options
- **Bodies**: surfaces or solids.
- **Direction**: U and V, U or V.
- **U Count / V Count**: how many lines each way.

## Where it is
{{ui:DESIGN › SURFACE › INSPECT}} (open the menu under the group name)

{{show:an.iso}}
