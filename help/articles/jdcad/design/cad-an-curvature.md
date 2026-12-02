---
program: jdcad
area: DESIGN
kind: command
commands: [an.curvature]
keywords: [curvature map, curvature, tight bend]
related: [cad-guide-surfaces, cad-an-zebra, cad-an-curvature]
order: 421
---

# Curvature Map

Curvature Map colors faces by how sharply they bend: blue flat, through green, to red for the tightest bends.

## How to use it
1. Click **Curvature Map** under **INSPECT** in the SURFACE tab (also in the SOLID tab's INSPECT menu).
2. Click the bodies; the analysis is drawn while the dialog is open.
3. Set the options and click **OK**. It is kept in the browser's **Analysis** folder: its eye hides it, a double-click edits it, its right-click menu deletes it.

## Options
- **Bodies**: surfaces or solids.
- **Type**: Maximum (the larger bend at each point), Gaussian or Mean.
- **Radius Scale**: the radius drawn red; 0 uses the tightest bend on the bodies.

## Where it is
{{ui:DESIGN › SURFACE › INSPECT}} (open the menu under the group name)

{{show:an.curvature}}
