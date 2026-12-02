---
program: jdcad
area: DESIGN
kind: command
commands: [sm.hem]
keywords: [closed hem, flat hem, open hem, rolled hem, curl, teardrop hem, rope hem, double hem, safe edge, fold edge, hem deduction]
related: [cad-guide-sheet-metal-basics, cad-sm-flange, cad-sm-corner, cad-sm-rules, cad-guide-flat-patterns]
order: 30
---
# Hem

Hem folds the edge of a sheet back on itself. It makes six hem types: **Flat**, **Open**, **Rolled**, **Teardrop**, **Rope** and **Double**.

## How to use it
1. Click **Hem**.
2. Pick the **Type**.
3. Click the sheet **Edges** to hem ("Select sheet edges to hem"). Edges you picked before you clicked Hem go in on their own.
4. Set the sizes the type asks for. The dialog only shows the ones it uses.
5. Pick the **Bend Position**. Tick **Flip Direction** if it folds the wrong way.
6. Click OK.

## The six types
The pictures show each hem from its end, in 16 ga, at the sizes the dialog starts with.

### Flat
![Flat hem](hem-flat.svg)

Folded flat back onto the sheet. It uses **Length**. AlmostCAD models it with the rule's **Closed Hem Gap**, a hair of space, so the flat pattern can still be worked out. Its bend note reads FLAT HEM.

### Open
![Open hem](hem-open.svg)

Folded back with a space between the layers. It uses **Length** and **Gap**.

### Rolled
![Rolled hem](hem-rolled.svg)

A curl. It uses **Radius** and **Angle**. The angle can be up to 300 degrees. A rolled hem has no Length.

### Teardrop
![Teardrop hem](hem-teardrop.svg)

Rolled past 180 degrees, so its tail comes back toward the sheet and ends **Gap** away from it. It uses **Length**, **Gap** and **Radius**. The Gap must be smaller than the round's inside diameter (2 x Radius). For a wider gap, use an Open hem.

### Rope
![Rope hem](hem-rope.svg)

Rolled like a rolled hem (**Radius**), then turned back so the rest of its **Length** runs straight, parallel to the sheet, **Gap** away from it. The turn back uses the rule's bend radius. The Gap can't be bigger than 2 x Radius.

### Double
![Double hem](hem-double.svg)

Folded twice the same way: three layers with **Gap** between each. The raw edge ends up inside, between the sheet and the top layer, and stops **Setback** short of the inside of the first fold. The first fold's inside radius is half the thickness plus the Gap.

> Note: The shapes of the Teardrop, Rope and Double hems above are AlmostCAD's own reading of them. Check one against a test piece before you lean on it for a job.

## Options
| Option | What it does |
| --- | --- |
| Type | **Flat**, **Open**, **Rolled**, **Teardrop**, **Rope** or **Double**. |
| Edges | The sheet edges to hem. |
| Length | How far the hem reaches back over the sheet, measured from the outside of its fold. Starts at 1/2 in. Every type but Rolled. |
| Gap | The space the hem leaves (see each type). Starts at 1/16 in. Open, Teardrop, Rope and Double. |
| Angle | How far the curl turns. Starts at 225 deg. Rolled only. |
| Radius | The inside radius of the curl or the round. Starts at 1/8 in. Rolled, Teardrop and Rope. |
| Setback | How far short of the first fold the raw edge stops. Starts at one thickness of the sheet you picked. Double only. |
| Bend Position | **Tangent** (the default): the outside of the fold sits where the edge was, so the part keeps its size. **Adjacent**: the fold starts at the edge, so the part grows by the fold. |
| Flip Direction | Folds to the other side of the sheet. |
| Miter Corners | Where two hems in this Hem meet at a corner, cuts each on the line between them, with the rule's **Miter Gap** and corner relief. |
| Override Rules | Shows the rows below. |
| Bend Relief Override | Open and Double hems only (grayed for the others): its own **Bend Relief Shape**, **Relief Width** and **Relief Depth** for the relief cut where AlmostCAD shortens the hem to clear metal, instead of the rule's. |
| 2-Bend and 3-Bend Corner Override | Always grayed: "Corner overrides do not apply to hems". |

## The flat pattern
- A hem's flat length comes from the bend math: the rule's K factor and the hem's radius, like any bend.
- Set a **Hem Deduction** in [Sheet Metal Rules](cmd:sm.rules) and flat and double hems take their flat length from it instead. With Tangent, a flat hem adds its Length less the deduction to the blank. A double hem adds twice that. With Adjacent, each also adds the outside radius of the first fold. The other types keep the bend math.
- The flat pattern card's bend table gets a **Hem** column naming each hem's fold. With **Bend notes** ticked, the DXF's notes name it too, for example UP 180° R0.005 FLAT HEM, or DOUBLE HEM FOLD 2.

## Tips
- If OK stays off, the dialog says why, for example "The double hem Setback must be smaller than its Length".
- If a hem would hit metal already there, AlmostCAD shortens it and says so.
- Two hems that would take the same metal at a corner are refused, naming both walls, for example "Wall 2 of Hem1 overlaps wall 1 of Hem1 by 0.1234 in at the corner: tick Miter Corners, or hem one of these edges in a Hem of its own."
- If an edge you picked is gone after you change an earlier step, the other edges are hemmed and the step turns yellow. See [When a step turns yellow or red](help:cad-guide-timeline-warnings).
- A flat hem made before AlmostCAD 0.102.0 is still a flat hem. Its old Flat (closed) label now reads Flat.
- [Fab Check](cmd:fab.check) checks each hem by its type: the return of a flat, open, teardrop, rope or double hem, the inside of an open, teardrop or rope hem, a teardrop's opening and a rolled hem's radius.

## Where it is
{{ui:DESIGN › SHEET METAL › CREATE}}

{{show:sm.hem}}
