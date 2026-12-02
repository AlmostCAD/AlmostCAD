---
program: jdcad
area: DESIGN
kind: command
commands: [an.minRadius]
keywords: [minimum radius, tightest bend, bend radius check]
related: [cad-guide-surfaces, cad-an-zebra, cad-an-curvature]
order: 425
---

# Minimum Radius

Minimum Radius shows in red where faces bend tighter than a radius you set, and marks the tightest radius found with its value.

## How to use it
1. Click **Minimum Radius** under **INSPECT** in the SURFACE tab (also in the SOLID tab's INSPECT menu).
2. Click the bodies; the analysis is drawn while the dialog is open.
3. Set the options and click **OK**. It is kept in the browser's **Analysis** folder: its eye hides it, a double-click edits it, its right-click menu deletes it.

## Options
- **Bodies**: surfaces or solids.
- **Minimum Radius**: faces bending tighter than this are red.

## Tips
- Flat faces bend nowhere: a body of only flat faces shows no mark.

## Where it is
{{ui:DESIGN › SURFACE › INSPECT}} (open the menu under the group name)

{{show:an.minRadius}}
