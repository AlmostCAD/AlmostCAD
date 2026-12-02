---
program: jdcad
area: DESIGN
kind: command
commands: [an.draft]
keywords: [draft analysis, draft, undercut, pull direction, mold]
related: [cad-guide-surfaces, cad-an-zebra, cad-an-curvature]
order: 423
---

# Draft Analysis

Draft Analysis colors faces by their angle to a pull direction: green where a face has the draft angle or more, yellow where it has less, red where it leans back (an undercut).

## How to use it
1. Click **Draft Analysis** under **INSPECT** in the SURFACE tab (also in the SOLID tab's INSPECT menu).
2. Click the bodies; the analysis is drawn while the dialog is open.
3. Set the options and click **OK**. It is kept in the browser's **Analysis** folder: its eye hides it, a double-click edits it, its right-click menu deletes it.

## Options
- **Bodies**: surfaces or solids.
- **Direction**: optional: a plane, flat face, axis or straight edge for the pull direction; left empty, up (+Z).
- **Draft Angle**: the angle a face needs.
- **Flip Direction**: pull the other way.

## Where it is
{{ui:DESIGN › SURFACE › INSPECT}} (open the menu under the group name)

{{show:an.draft}}
