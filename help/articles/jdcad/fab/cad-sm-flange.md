---
program: jdcad
area: DESIGN
kind: command
commands: [sm.flange]
keywords: [base flange, edge flange, sheet metal, bend up a wall, return flange, make sheet metal]
related: [cad-guide-sheet-metal-basics, cad-sm-contour, cad-sm-rules, cad-sm-hem]
order: 10
---
# Flange

Flange makes sheet metal. With a closed sketch shape it builds the base sheet. With sheet edges it folds a flange up off each edge.

## How to use it
**Base flange (the first piece of a part)**
1. Draw a closed shape in a sketch and finish the sketch.
2. Click **Flange**.
3. Click the shape (the profile). The dialog shows **Rule**, **Side** and **Operation**.
4. Pick the **Rule** (the gauge and bend rules). Pick **Side** and **Operation**, then click OK.

**Edge flange (a wall off an existing sheet)**
1. Click **Flange**, then click one or more sheet edges. Edges you picked before starting go in on their own.
2. Set **Height** and **Angle**. An arrow at the first edge drags the height.
3. Pick **Height Datum** and **Bend Position**, then click OK.

You can't mix a profile and edges in one flange. Picking the other kind clears the first pick.

## Options
| Option | What it does |
| --- | --- |
| Rule | The sheet metal rule for a base flange: thickness, K factor, bend radius, reliefs. Rules from your library are copied into the design when you use them. |
| Side | Base flange only. **Side 1**, **Side 2** or **Symmetric**: which way the thickness grows from the sketch. |
| Operation | Base flange only. **New Body** or **Join**. |
| Height | How tall the flange is. Starts at 1 in. |
| Angle | Bend angle. Starts at 90 deg. |
| Height Datum | Where Height is measured to: **Outer (OML)**, **Inner (IML)** or **Straight leg only**. |
| Bend Position | **Inside (outer face flush)**, **Outside (inner face flush)**, **Bend from edge** or **Tangent to side**. |
| Flip Direction | Turns the flange to the other side of the sheet. |
| Extent | How much of the edge gets the flange: **Full edge**, **Offset from ends** (**Offset 1**, **Offset 2**) or **Width (centered)** (**Width**). |
| Custom Bend Radius | Tick it to type a **Bend Radius** for this flange. Off means the rule's radius. |

An edge flange uses the rule of the sheet it is on.

## Tips
- The rule also sets the bend relief and the corner relief. Check them in [Sheet Metal Rules](cmd:sm.rules).
- If the new flange would hit existing metal, AlmostCAD shortens it and says so ("Flange shortened by ... to clear existing material").
- Change a flange later by double-clicking it in the timeline.
- If an edge you picked is gone after you change an earlier step, the other flanges are made and the step turns yellow. See [When a step turns yellow or red](help:cad-guide-timeline-warnings).

## Where it is
{{ui:DESIGN › SHEET METAL › CREATE}}

{{show:sm.flange}}
