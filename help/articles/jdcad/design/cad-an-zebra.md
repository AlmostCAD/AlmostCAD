---
program: jdcad
area: DESIGN
kind: command
commands: [an.zebra]
keywords: [zebra, stripes, reflection, continuity check, smoothness]
related: [cad-guide-surfaces, cad-an-zebra, cad-an-curvature]
order: 420
---

# Zebra

Zebra draws stripes reflected on faces. Where faces meet, a stripe that kinks shows a crease (no tangency) and one that jumps in width shows a jump in curvature.

## How to use it
1. Click **Zebra** under **INSPECT** in the SURFACE tab (also in the SOLID tab's INSPECT menu).
2. Click the bodies; the analysis is drawn while the dialog is open.
3. Set the options and click **OK**. It is kept in the browser's **Analysis** folder: its eye hides it, a double-click edits it, its right-click menu deletes it.

## Options
- **Bodies**: surfaces or solids.
- **Direction**: Horizontal or Vertical stripes.
- **Density**: how many stripes.
- **Lock Stripes**: on: the stripes stay on the model as the view turns; off: they follow the view.

## Where it is
{{ui:DESIGN › SURFACE › INSPECT}} (open the menu under the group name)

{{show:an.zebra}}
